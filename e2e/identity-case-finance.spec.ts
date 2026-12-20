import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { csrfPost, fixture, prepareOrder, receiptId } from "./order-helpers";

const SUPPORT_CONSOLE = "/api/v1/staff/console/support-refunds";
const FINANCE_CONSOLE = "/api/v1/staff/console/finance-refunds";
const STAFF_REFUNDS_API = "/api/v1/staff/support/refunds";
const CUSTOMER_REFUNDS_API = "/api/v1/account/support/cases/refunds";

type CustomerRefundsBody = {
  case_reference: string;
  order_reference: string;
  order_payment_status: string;
  confirmed_refund_total: string;
  has_confirmed_refund: boolean;
  refunds: {
    id: string;
    kind: string;
    status: string;
    confirmed: boolean;
    confirmed_at: string | null;
    amount?: string;
    refund_scope?: string;
  }[];
};

async function enterPlatform(page: Page, email: string): Promise<number> {
  await signIn(page, email);
  await button(page, "Platform").click();
  await button(page, "Set up authenticator").click();
  const key = await page.locator("code").innerText();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
  await expect(page.getByRole("link", { name: "Staff console" })).toBeVisible();
  const session = (await (await page.request.get("/api/v1/auth/session")).json()) as {
    grant_id: number;
  };
  return session.grant_id;
}

async function hostedApprove(page: Page) {
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Continue payment" }).click();
  const provider = await popup;
  await Promise.all([
    provider.waitForResponse(
      response => response.request().method() === "POST" && response.status() === 200,
    ),
    button(provider, "Approve").click(),
  ]);
  await provider.close();
  await button(page, "Check payment status").click();
  await expect(page.getByRole("main").getByText("Paid", { exact: true })).toBeVisible();
}

test.describe("support case refund requests and finance reconciliation", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("enforces role boundaries, duplicate prevention, rejection, and confirmed partial refund reconciliation", async ({
    page,
    browser,
  }) => {
    // Customer places and pays an electronic order, then opens a support case.
    await prepareOrder(page);
    await fixture(page, "payments-mixed");
    await button(page, "Refresh quote").click();
    await button(page, "Review quote").click();
    await page.getByRole("radio", { name: /Electronic payment/ }).check();
    await button(page, "Place order").click();
    await expect(page.getByRole("link", { name: "Continue payment" })).toBeVisible();
    const orderId = receiptId(page);
    await hostedApprove(page);

    const orderPayload = (await (
      await page.request.get(`/api/v1/account/orders/${orderId}`)
    ).json()) as { reference: string; total: string };
    const orderRef = orderPayload.reference;

    await page.goto(`/en/help?order=${encodeURIComponent(orderId)}`);
    await page.getByLabel("Issue topic").selectOption("payment_refund");
    await page.getByLabel("Summary (optional)").fill("Damaged item refund");
    await page.getByLabel("Private message").fill("One item arrived damaged, please review.");
    await button(page, "Open support case").click();
    await expect(page).toHaveURL(/\/en\/help\?case=SC-[A-F0-9]{8}$/);
    const caseRef = new URL(page.url()).searchParams.get("case")!;

    // Customer cannot access staff refund endpoints or consoles.
    expect((await page.request.get(SUPPORT_CONSOLE)).status()).toBe(403);
    expect((await page.request.get(FINANCE_CONSOLE)).status()).toBe(403);
    expect((await page.request.get(STAFF_REFUNDS_API)).status()).toBe(403);
    expect((await csrfPost(page, "staff/support/refunds/decision", {})).status()).toBe(403);

    const initialCust = (await (
      await page.request.get(`${CUSTOMER_REFUNDS_API}?reference=${encodeURIComponent(caseRef)}`)
    ).json()) as CustomerRefundsBody;
    expect(initialCust.refunds).toEqual([]);
    expect(initialCust.confirmed_refund_total).toBe("0.00");
    expect(initialCust.has_confirmed_refund).toBe(false);

    const agentContext = await browser.newContext();
    const financeContext = await browser.newContext();
    try {
      const agent = await agentContext.newPage();
      const finance = await financeContext.newPage();

      // Support agent enters platform console and verifies finance actions are forbidden.
      const agentGrant = await enterPlatform(agent, "refund-agent@example.test");
      expect((await agent.request.get(FINANCE_CONSOLE)).status()).toBe(403);

      const supResp = await agent.goto(`${SUPPORT_CONSOLE}?reference=${encodeURIComponent(caseRef)}`);
      expect(supResp?.status()).toBe(200);
      expect(supResp?.headers()["cache-control"]).toContain("no-store");
      expect(supResp?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

      const rejectRationale = "E2E-PRIVATE-REJECT-RATIONALE";
      const rejectEvidence = "E2E-PRIVATE-REJECT-EVIDENCE";
      await agent.getByLabel("Amount in order currency").fill("25.00");
      await agent.getByLabel("Internal rationale (staff only)").fill(rejectRationale);
      await button(agent, "Submit to finance").click();
      await expect(
        agent.getByText("Refund request recorded for finance review. No money was issued."),
      ).toBeVisible();
      await expect(agent.getByText("Awaiting finance review", { exact: true })).toBeVisible();

      const firstList = (await (
        await agent.request.get(`${STAFF_REFUNDS_API}?reference=${encodeURIComponent(caseRef)}`)
      ).json()) as { requests: { id: string; claim: string; status: string }[] };
      expect(firstList.requests).toHaveLength(1);
      const firstReqId = firstList.requests[0].id;
      const firstClaim = firstList.requests[0].claim;

      // Support cannot approve or reject its own request.
      const unauthApprove = await csrfPost(agent, "staff/support/refunds/decision", {
        grant_id: agentGrant,
        request_id: firstReqId,
        action: "approve",
        revision: 1,
        evidence: "Support self approval",
        submission_key: "e2e-unauth-approve",
      });
      expect(unauthApprove.status()).toBe(403);

      // Simultaneous/duplicate request with a different key is blocked while active.
      const dupSubmit = await csrfPost(agent, "staff/support/refunds", {
        grant_id: agentGrant,
        reference: caseRef,
        amount: "25.00",
        rationale: "Duplicate attempt",
        submission_key: "e2e-dup-active-key",
      });
      expect(dupSubmit.status()).toBe(409);

      // Customer sees no unreviewed request and no private rationale.
      const pendingCustRes = await page.request.get(
        `${CUSTOMER_REFUNDS_API}?reference=${encodeURIComponent(caseRef)}`,
      );
      const pendingCustText = await pendingCustRes.text();
      expect(pendingCustText).not.toContain(rejectRationale);
      expect(pendingCustText).not.toContain(firstClaim);
      expect((JSON.parse(pendingCustText) as CustomerRefundsBody).refunds).toEqual([]);

      // Finance enters platform console and verifies support submission console is forbidden.
      await enterPlatform(finance, "case-finance@example.test");
      expect((await finance.request.get(SUPPORT_CONSOLE)).status()).toBe(403);

      const finResp = await finance.goto(`${FINANCE_CONSOLE}?status=requested`);
      expect(finResp?.status()).toBe(200);
      expect(finResp?.headers()["cache-control"]).toContain("no-store");
      expect(finResp?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

      const firstCard = finance.getByRole("article").filter({ hasText: caseRef });
      await expect(firstCard).toContainText(orderRef);
      await expect(firstCard).toContainText("25.00 ILS");
      await expect(firstCard).toContainText(rejectRationale);
      await firstCard.getByLabel("Decision evidence / notes (staff only)").fill(rejectEvidence);
      await firstCard.getByRole("button", { name: "Reject request" }).click();
      await expect(
        finance.getByText("Refund request rejected. No money was issued."),
      ).toBeVisible();

      // Customer sees rejected with confirmed=false, no amount, and no internal notes.
      const rejCustRes = await page.request.get(
        `${CUSTOMER_REFUNDS_API}?reference=${encodeURIComponent(caseRef)}`,
      );
      const rejCustText = await rejCustRes.text();
      expect(rejCustText).not.toContain(rejectRationale);
      expect(rejCustText).not.toContain(rejectEvidence);
      expect(rejCustText).not.toContain(firstClaim);
      const rejCust = JSON.parse(rejCustText) as CustomerRefundsBody;
      expect(rejCust.confirmed_refund_total).toBe("0.00");
      expect(rejCust.has_confirmed_refund).toBe(false);
      expect(rejCust.refunds[0]).toMatchObject({ status: "rejected", confirmed: false });
      expect(rejCust.refunds[0].amount).toBeUndefined();

      // Support submits a second partial refund request (40.00).
      const partialRationale = "E2E-PRIVATE-PARTIAL-RATIONALE";
      const partialEvidence = "E2E-PRIVATE-PARTIAL-EVIDENCE";
      const partialKey = "e2e-partial-req-1";
      const createdPartial = await csrfPost(agent, "staff/support/refunds", {
        grant_id: agentGrant,
        reference: caseRef,
        order_reference: orderRef,
        amount: "40.00",
        rationale: partialRationale,
        submission_key: partialKey,
        escalation_key: "e2e-esc-partial",
      });
      expect(createdPartial.status()).toBe(201);
      const partialBody = (await createdPartial.json()) as { id: string; claim: string };

      // Finance approves the partial refund through the existing electronic refund workflow.
      await finance.goto(`${FINANCE_CONSOLE}?status=requested`);
      const partialCard = finance.getByRole("article").filter({ hasText: partialBody.claim });
      await expect(partialCard).toContainText("40.00 ILS");
      await expect(partialCard).toContainText(partialRationale);
      await partialCard.getByLabel("Decision evidence / notes (staff only)").fill(partialEvidence);
      await partialCard.getByRole("button", { name: "Approve refund" }).click();
      await expect(
        finance.getByText("Finance approval processed through the existing refund workflow."),
      ).toBeVisible();

      // Exact submission replay returns 200 replayed without duplicating refunds.
      const replayPartial = await csrfPost(agent, "staff/support/refunds", {
        grant_id: agentGrant,
        reference: caseRef,
        order_reference: orderRef,
        amount: "40.00",
        rationale: partialRationale,
        submission_key: partialKey,
        escalation_key: "e2e-esc-partial",
      });
      expect(replayPartial.status()).toBe(200);
      expect(((await replayPartial.json()) as { replayed: boolean }).replayed).toBe(true);

      // Support tracks completed status in the support console.
      await agent.goto(`${SUPPORT_CONSOLE}?reference=${encodeURIComponent(caseRef)}`);
      await expect(agent.getByText("Completed", { exact: true })).toBeVisible();

      // Customer sees confirmed partial refund with zero private staff details.
      const doneCustRes = await page.request.get(
        `${CUSTOMER_REFUNDS_API}?reference=${encodeURIComponent(caseRef)}`,
      );
      const doneCustText = await doneCustRes.text();
      for (const secret of [
        rejectRationale,
        rejectEvidence,
        partialRationale,
        partialEvidence,
        firstClaim,
        partialBody.claim,
        "refund-agent@example.test",
        "case-finance@example.test",
      ]) {
        expect(doneCustText).not.toContain(secret);
      }
      const doneCust = JSON.parse(doneCustText) as CustomerRefundsBody;
      expect(doneCust.order_payment_status).toBe("partially_refunded");
      expect(doneCust.confirmed_refund_total).toBe("40.00");
      expect(doneCust.has_confirmed_refund).toBe(true);
      expect(
        doneCust.refunds.filter(row => row.confirmed && row.status === "completed"),
      ).toHaveLength(1);

      await page.goto(`/en/help?case=${caseRef}`);
      await expect(page.getByText(/Refund confirmed/)).toContainText("40.00 ILS");
      // Order receipt UI reconciles with the confirmed partial refund.
      await page.goto(`/en/orders/${orderId}`);
      await expect(page.getByText(/Electronic refund.*Partially refunded/)).toContainText("40.00 ILS");
      await page.reload();
      await expect(page.getByText(/Electronic refund.*Partially refunded/)).toHaveCount(1);
    } finally {
      await agentContext.close();
      await financeContext.close();
    }
  });
});

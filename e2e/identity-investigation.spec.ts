import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { csrfPost, placeOrder, prepareOrder, receiptId } from "./order-helpers";

const CASES_CONSOLE_PATH = "/api/v1/staff/console/cases";
const STAFF_CASES_API = "/api/v1/staff/support/cases";

async function enterSupportPlatform(page: Page, email: string) {
  await signIn(page, email);
  expect((await page.request.get(CASES_CONSOLE_PATH)).status()).toBe(403);
  await button(page, "Platform").click();
  await button(page, "Set up authenticator").click();
  const key = await page.locator("code").innerText();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
  await expect(page.getByRole("link", { name: "Staff console" })).toBeVisible();
}

test("support investigation keeps notes internal, audits transitions, notifies customer, and allows reopening", async ({
  page,
  browser,
}) => {
  await prepareOrder(page);
  await placeOrder(page);
  const orderId = receiptId(page);

  await page.goto(`/en/help?order=${encodeURIComponent(orderId)}`);
  await page.getByLabel("Issue topic").selectOption("missing_item");
  await page.getByLabel("Summary (optional)").fill("Missing lentil soup");
  await page.getByLabel("Private message").fill("The soup cup was missing from my bag.");
  await button(page, "Open support case").click();
  await expect(page).toHaveURL(/\/en\/help\?case=SC-[A-F0-9]{8}$/);
  const caseRef = new URL(page.url()).searchParams.get("case")!;
  expect(caseRef).toMatch(/^SC-[A-F0-9]{8}$/);

  const internalNoteMarker = "INTERNAL-ONLY-MARKER-112";
  const internalEscMarker = "INTERNAL-ESCALATION-REASON-112";
  const publicReplyText = "We checked with the kitchen and will update you shortly.";
  const resolutionSummary = "Confirmed the missing item with the restaurant.";

  const agent = await browser.newPage();
  const peer = await browser.newPage();
  const finance = await browser.newPage();
  const stranger = await browser.newPage();

  try {
    // Unauthorized platform staff (finance without support) is denied.
    await enterSupportPlatform(finance, "investigation-finance@example.test");
    expect((await finance.request.get(CASES_CONSOLE_PATH)).status()).toBe(403);
    expect((await finance.request.get(STAFF_CASES_API)).status()).toBe(403);

    // Primary support agent investigates, adds private note, replies publicly, escalates, and reassigns.
    await enterSupportPlatform(agent, "case-agent@example.test");
    await agent.goto(CASES_CONSOLE_PATH);
    await expect(agent.getByRole("link", { name: caseRef })).toBeVisible();
    await agent.getByRole("link", { name: caseRef }).click();
    await expect(agent).toHaveURL(new RegExp(`/staff/console/cases/detail\\?reference=${caseRef}$`));

    await button(agent, "Assign").click();
    await expect(agent.getByText("Case assigned.")).toBeVisible();

    await button(agent, "Start investigation").click();
    await expect(agent.getByText("Investigation started.")).toBeVisible();

    await agent.getByLabel("Internal note body").fill(internalNoteMarker);
    await button(agent, "Save internal note").click();
    await expect(agent.getByText("Internal note saved (staff only).")).toBeVisible();
    await expect(agent.getByText(internalNoteMarker)).toBeVisible();

    await agent.getByLabel("Reply message (visible to customer)").fill(publicReplyText);
    await button(agent, "Send public reply").click();
    await expect(agent.getByText("Public reply sent to customer.")).toBeVisible();

    await agent.getByLabel("Escalate to").selectOption("operations");
    await agent.getByLabel("Internal escalation reason").fill(internalEscMarker);
    await button(agent, "Escalate case").click();
    await expect(agent.getByText("Case escalated.")).toBeVisible();

    const peerOption = agent.getByLabel("Support agent").locator("option", {
      hasText: "case-peer@example.test",
    });
    const peerValue = await peerOption.getAttribute("value");
    expect(peerValue).toBeTruthy();
    await agent.getByLabel("Support agent").selectOption(peerValue!);
    await agent.getByLabel("Internal handoff note (optional)").fill("Handing off to peer");
    await button(agent, "Reassign").click();
    await expect(agent.getByText("Case reassigned.")).toBeVisible();

    // Reassigned peer sees full internal history and resolves with recorded outcome.
    await enterSupportPlatform(peer, "case-peer@example.test");
    await peer.goto(`${CASES_CONSOLE_PATH}/detail?reference=${encodeURIComponent(caseRef)}`);
    await expect(peer.getByText(internalNoteMarker)).toBeVisible();
    await expect(peer.getByText(internalEscMarker, { exact: true })).toBeVisible();
    await expect(peer.getByText("Handing off to peer")).toBeVisible();

    await peer.getByLabel("Resolution outcome").selectOption("order_issue_confirmed");
    await peer.getByLabel("Customer-visible outcome summary").fill(resolutionSummary);
    await button(peer, "Resolve case").click();
    await expect(peer.getByText("Case resolved with recorded outcome.")).toBeVisible();

    // Customer checks localized EN and AR inbox alerts with zero internal markers.
    await page.goto("/en/inbox");
    const enAlerts = page.getByRole("article").filter({ hasText: caseRef });
    await expect(enAlerts.first()).toBeVisible();
    expect(await enAlerts.count()).toBeGreaterThanOrEqual(4);
    await expect(page.getByRole("main")).not.toContainText(internalNoteMarker);
    await expect(page.getByRole("main")).not.toContainText(internalEscMarker);

    await page.goto("/inbox");
    await expect(page.getByRole("article").filter({ hasText: caseRef }).first()).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(internalNoteMarker);
    await expect(page.getByRole("main")).not.toContainText(internalEscMarker);

    // Customer opens case, verifies public thread/outcome and zero internal leaks, reopens, and replies.
    const caseResponsePromise = page.waitForResponse(
      res => res.url().includes(`account/support/cases?reference=${caseRef}`) && res.status() === 200,
    );
    await page.goto("/en/inbox");
    await enAlerts.first().getByRole("link", { name: "View case" }).click();
    const caseJsonText = await (await caseResponsePromise).text();
    expect(caseJsonText).not.toContain(internalNoteMarker);
    expect(caseJsonText).not.toContain(internalEscMarker);
    expect(caseJsonText).not.toContain("case-agent@example.test");
    expect(caseJsonText).not.toContain("case-peer@example.test");

    await expect(page.getByText(publicReplyText)).toBeVisible();
    await expect(page.getByText(resolutionSummary)).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(internalNoteMarker);
    await expect(page.getByRole("main")).not.toContainText(internalEscMarker);

    await page
      .getByLabel("Still unresolved? Reopen this case")
      .fill("The replacement has not arrived yet, please review again.");
    await button(page, "Reopen case").click();
    await expect(page.getByText("Case reopened.")).toBeVisible();
    await expect(page.getByText(publicReplyText)).toBeVisible();
    await expect(page.getByText("Case resolved", { exact: true })).toBeVisible();
    await expect(page.getByText("Case reopened", { exact: true })).toBeVisible();

    await page.getByLabel("Reply privately").fill("Available on phone if you need details.");
    await button(page, "Send reply").click();
    await expect(page.getByText("Reply sent privately.")).toBeVisible();

    // Separate customer cannot open, reply to, or reopen someone else's case.
    await signIn(stranger, process.env.BB02_EMAIL2!);
    await stranger.goto(`/en/help?case=${encodeURIComponent(caseRef)}`);
    await expect(stranger.getByRole("heading", { name: "Case not found" })).toBeVisible();
    expect(
      (
        await csrfPost(stranger, "account/support/cases/reply", {
          reference: caseRef,
          body: "Intruder reply",
          submission_key: "e2e-intr-reply",
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await csrfPost(stranger, "account/support/cases/reopen", {
          reference: caseRef,
          body: "Intruder reopen",
          submission_key: "e2e-intr-reopen",
        })
      ).status(),
    ).toBe(404);
  } finally {
    await agent.close();
    await peer.close();
    await finance.close();
    await stranger.close();
  }
});

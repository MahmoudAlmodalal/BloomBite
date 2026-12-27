import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { fixture, prepareOrder, receiptId } from "./order-helpers";

async function enter(page: Page, name: string, path: string) {
  await page.goto("/en/sign-in?returnTo=" + encodeURIComponent(path));
  await page.getByLabel("Email", { exact: true }).fill(name + "@example.test");
  await page.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
  await button(page, "Sign in").click();
  await button(page, "Set up authenticator").click();
  await page.getByLabel("Authenticator code").fill(authenticator(await page.locator("code").innerText()));
  await button(page, "Verify and enter").click();
  await expect(page).toHaveURL(path);
}

async function submit(page: Page, label: string) {
  page.once("dialog", dialog => dialog.accept());
  const result = page.waitForResponse(r => r.request().method() === "POST" && r.url().includes("/api/v1/staff/"));
  const navigation = page.waitForEvent("load");
  await button(page, label).click();
  const response = await result;
  expect(response.ok(), response.url() + " " + response.status()).toBe(true);
  await navigation;
}

test("restaurant performance uses a scoped period and private download", async ({ page, browser }) => {
  const path = "/admin/finance/reports?start=2001-01-01&end=2001-02-01";
  await enter(page, "performance-agent", path);
  await expect(page.getByText("No results for this period")).toBeVisible();
  await page.reload();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download JSON" }).click();
  expect((await download).suggestedFilename()).toContain("performance-2001-01-01");
  const denied = await browser.newPage();
  await enter(denied, "performance-restricted", path);
  await expect(denied.getByRole("heading", { name: "Administrator access required" })).toBeVisible();
  expect((await denied.request.get("/api/v1/staff/performance/export")).status()).toBe(403);
  await denied.close();
});

test("settlements separate preparation, approval, payout recording and reconciliation", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const response = await page.request.post("http://127.0.0.1:3211/fixtures/seed-settlements", {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(200);
  const { restaurant_id, batch_id } = await response.json();
  const base = "/admin/finance/settlements/";
  const path = base + "batches?beneficiary_type=restaurant&beneficiary_id=" + restaurant_id + "&currency=ILS";
  await enter(page, "batches-agent", path);
  await submit(page, "Prepare batch");
  const link = page.getByRole("link").filter({ hasText: "Pending review" }).first();
  await link.click();
  await expect(page).toHaveURL(/batch_id=/);
  await expect(button(page, "approve")).toHaveCount(0);
  const reviewer = await browser.newPage();
  await enter(reviewer, "batches-reviewer", page.url().replace(/^https?:\/\/[^/]+/, ""));
  await submit(reviewer, "approve");
  await expect(reviewer.getByRole("link").filter({ hasText: "Approved" }).first()).toBeVisible();
  await reviewer.close();
  const payoutPath = base + "payouts?batch_id=" + batch_id;
  const recorder = await browser.newPage();
  await enter(recorder, "payouts-agent", payoutPath);
  await recorder.getByLabel("Bank reference").fill("BANK-" + batch_id);
  await recorder.getByLabel("Evidence").fill("Bank confirmation");
  await submit(recorder, "Record payout");
  await expect(recorder.getByText(/Bank confirmation/)).toBeVisible();
  await recorder.close();
  const checker = await browser.newPage();
  await enter(checker, "payouts-reviewer", payoutPath);
  await checker.getByLabel("Amount").fill("90.00");
  await checker.getByLabel("Evidence").fill("Independent statement");
  await submit(checker, "Reconcile payout");
  await expect(checker.getByText("Reconciled", { exact: true })).toBeVisible();
  await checker.close();
});

test("support investigates a paid order and only finance can approve the confirmed refund", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await prepareOrder(page);
  await fixture(page, "payments-mixed");
  try {
    await button(page, "Refresh quote").click();
    await button(page, "Review quote").click();
    await page.getByRole("radio", { name: /Electronic payment/ }).check();
    await button(page, "Place order").click();
    const payment = page.getByRole("link", { name: "Continue payment" });
    await expect(payment).toBeVisible();
    const id = receiptId(page);
    const popup = page.waitForEvent("popup");
    await payment.click();
    const provider = await popup;
    await Promise.all([provider.waitForResponse(r => r.request().method() === "POST" && r.ok()), button(provider, "Approve").click()]);
    await provider.close();
    await button(page, "Check payment status").click();
    await expect(page.getByText("Paid", { exact: true })).toBeVisible();
    await page.goto("/en/help?order=" + id);
    await page.getByLabel("Issue topic").selectOption("payment_refund");
    await page.getByLabel("Private message").fill("A side dish was missing.");
    await button(page, "Open support case").click();
    await expect(page).toHaveURL(/case=SC-/);
    const ref = new URL(page.url()).searchParams.get("case")!;
    const support = await browser.newPage();
    await enter(support, "investigation-agent", "/admin/support/detail?reference=" + ref);
    await support.getByRole("textbox", { name: "Internal note", exact: true }).fill("Internal delivery check");
    await submit(support, "Internal note");
    await expect(support.getByText("Internal delivery check").first()).toBeVisible();
    await support.getByRole("link", { name: "Refund requests" }).click();
    await support.getByLabel("Amount", { exact: true }).fill("1.00");
    await support.getByLabel("Reason", { exact: true }).fill("Missing dish");
    await submit(support, "Request finance review");
    await expect(support.getByText("Missing dish", { exact: true })).toBeVisible();
    await expect(button(support, "Approve refund")).toHaveCount(0);
    await support.goto("/admin/support/finance-refunds?reference=" + ref);
    await expect(support.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await support.close();
    const finance = await browser.newPage();
    await enter(finance, "finance_review-agent", "/admin/support/finance-refunds?reference=" + ref);
    await finance.getByLabel("Evidence").first().fill("Verified with kitchen");
    await submit(finance, "Approve refund");
    await expect(finance.getByText("Completed", { exact: true }).first()).toBeVisible();
    await finance.close();
    await page.reload();
    await expect(page.getByText(/Refund confirmed/)).toContainText("1.00 ILS");
    await expect(page.getByText("Internal delivery check")).toHaveCount(0);
    await expect(page.getByText("Verified with kitchen")).toHaveCount(0);
  } finally {
    await fixture(page, "quote-reset");
  }
});

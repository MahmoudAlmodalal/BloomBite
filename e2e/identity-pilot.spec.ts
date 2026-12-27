import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { BACKEND, csrfPost, fetchCart, fetchOrdersList, fixture, prepareOrder } from "./order-helpers";

async function simulateApproval(page: Page, approved: boolean) {
  const response = await page.request.post(`${BACKEND}/fixtures/pilot-${approved ? "on" : "off"}`, {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

test("pilot eligibility follows the active customer and an emergency pause preserves receipts", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await prepareOrder(page);
  const buyer = await (await page.request.get("/api/v1/auth/session")).json();
  const admin = await browser.newPage();
  try {
    await signIn(admin, "pilot-admin@example.test");
    await button(admin, "Platform").click();
    await button(admin, "Set up authenticator").click();
    await admin.getByLabel("Authenticator code").fill(authenticator(await admin.locator("code").innerText()));
    await button(admin, "Verify and enter").click();
    await expect(button(admin, "View sessions")).toBeVisible();
    const { grant_id } = await (await admin.request.get("/api/v1/auth/session")).json();
    const area = await simulateApproval(page, true);
    const change = async (customers: number[], active: boolean) => {
      const current = await admin.request.get("/api/v1/staff/rollout");
      expect(current.status()).toBe(200);
      const { revision } = await current.json();
      const result = await csrfPost(admin, "staff/rollout", {
        grant_id, revision, customers, areas: [area], orders: active, payments: active,
        promotions: false, dispatch: active, reason: "Isolated acceptance exercise",
      });
      expect(result.status()).toBe(200);
      expect((await result.json()).revision).toBe(revision + 1);
    };
    await change([], true);
    await page.reload();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(/outside delivery area|coverage/i);
    await expect(button(page, "Place order")).toHaveCount(0);
    expect((await fetchCart(page)).lines).toHaveLength(1);
    await change([buyer.id], true);
    await page.reload();
    await button(page, "Review quote").click();
    const placed = page.waitForResponse(r => r.url().endsWith("/account/orders") && r.request().method() === "POST");
    await button(page, "Place order").click();
    const receipt = await placed;
    expect(receipt.status()).toBe(201);
    const { reference } = await receipt.json();
    await expect(page.getByRole("main").getByText(reference, { exact: true })).toBeVisible();
    await change([], false);
    await page.reload();
    await expect(page.getByRole("main").getByText(reference, { exact: true })).toBeVisible();
    expect((await fetchOrdersList(page)).filter(order => order.reference === reference)).toHaveLength(1);
  } finally {
    await admin.close();
    await simulateApproval(page, false);
    await fixture(page, "quote-reset");
  }
});

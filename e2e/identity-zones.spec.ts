import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("an owner picks approved delivery and cannot save a choice withdrawn while editing", async ({ page }) => {
  await signIn(page, "other-owner@example.test");
  await button(page, "Restaurant · Other").click();
  const area = page.getByRole("combobox", { name: "Market" });
  await expect(area).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Harbor" })).toHaveCount(0);
  await expect(area.locator("option")).toHaveText(["No delivery", "Restaurant delivery"]);
  await area.selectOption("merchant");
  await expect(page.getByText("Fee 8.50 ILS · Minimum 35.00 ILS")).toBeVisible();
  await button(page, "Save delivery").click();
  await expect(page.getByText("Delivery saved.")).toBeVisible();
  await page.reload();
  await expect(area).toHaveValue("merchant");
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const { grant_id } = await (await page.request.get("/api/v1/auth/session")).json();
  const foreign = await page.request.post("/api/v1/workspace/delivery", {
    headers: { "X-CSRFToken": csrfToken },
    data: { grant_id, zone_id: 1, revision: 1, mode: "platform" },
  });
  expect(foreign.status()).toBe(404);
  const disabled = await page.request.post("http://127.0.0.1:3211/fixtures/disable-delivery", {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(disabled.status()).toBe(204);
  await button(page, "Save delivery").click();
  await expect(page.getByText("This delivery option is no longer available.")).toBeVisible();
  await expect(area).toHaveCount(0);
  await expect(page.getByText("No approved delivery areas.")).toBeVisible();
});

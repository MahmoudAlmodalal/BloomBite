import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("a customer can review retention and keep access when closure is unconfirmed", async ({ page }) => {
  await signIn(page, process.env.BB02_EMAIL2!);
  await page.getByText("Privacy and data retention", { exact: true }).click();
  await expect(page.getByText(/no automatic deletion schedule/i)).toBeVisible();
  await expect(page.getByText(/delivery address and instructions/i)).toBeVisible();
  await button(page, "Request account closure").click();
  await expect(page.getByRole("link", { name: "Review your orders" })).toHaveAttribute("href", "/en/orders");
  const password = page.getByLabel("Confirm password");
  await expect(password).toBeFocused();
  await expect(password).toHaveAccessibleDescription(/Some profile details may be removed after review/);
  await password.fill("unused-test-password");
  await page.route("**/api/v1/account/close", route => route.fulfill({ json: { ok: false } }));
  await button(page, "Confirm closure").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Closure was not confirmed");
  await expect(password).toHaveValue("");
  await expect(password).toBeFocused();
  await expect(page).toHaveURL(/\/en\/account$/);
  await button(page, "Cancel").click();
  await expect(button(page, "Request account closure")).toBeFocused();
  await page.goto("/en/sign-in");
  await expect(page.getByText(/Account closure confirmed/)).toHaveCount(0);
});

for (const [path, title, retention, consent] of [
  ["/sign-in", "الخصوصية والاحتفاظ بالبيانات", "لا يوجد جدول حذف تلقائي", "تغيير الأذونات"],
  ["/en/dark/register", "Privacy and data retention", "After review", "change permissions"],
]) {
  test(`privacy is available without signing in on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.getByText(title, { exact: true }).press("Enter");
    await expect(page.getByText(retention, { exact: false })).toBeVisible();
    await expect(page.getByText(consent, { exact: false })).toBeVisible();
    const support = page.locator("a[href^='mailto:']");
    if (process.env.BB_SUPPORT_EMAIL) {
      await expect(support).toHaveAttribute("href", "mailto:" + process.env.BB_SUPPORT_EMAIL.trim());
    } else {
      await expect(support).toHaveCount(0);
    }
  });
}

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
  await password.fill("unused-test-password");
  await page.route("**/api/v1/account/close", route => route.fulfill({ json: { ok: false } }));
  await button(page, "Confirm closure").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Closure was not confirmed");
  await expect(page).toHaveURL(/\/en\/account$/);
  await button(page, "Cancel").click();
  await expect(button(page, "Request account closure")).toBeFocused();
  await page.goto("/en/sign-in");
  await expect(page.getByText(/Account closure confirmed/)).toHaveCount(0);
});

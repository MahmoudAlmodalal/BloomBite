import { expect, test } from "@playwright/test";
import { signIn } from "./identity-helpers";

test("push denial leaves the inbox usable and preferences independent", async ({ page }) => {
  await page.addInitScript(() => {
    let permission = "default";
    Object.defineProperty(window, "Notification", {
      value: {
        get permission() { return permission; },
        async requestPermission() { permission = "denied"; return permission; },
      },
    });
  });
  await signIn(page, process.env.BB02_EMAIL2!);
  await page.goto("/en/inbox");
  const enable = page.getByRole("button", { name: "Enable browser alerts" });
  await enable.click();
  await expect(page.getByText(/Notifications are blocked in browser settings/)).toBeVisible();
  const offers = page.getByRole("switch", { name: "Promotional offers" });
  const operational = page.getByRole("switch", { name: "Operational alerts" });
  await expect(offers).not.toBeChecked();
  const initial = await operational.getAttribute("aria-checked");
  await offers.click();
  await expect(offers).toBeChecked();
  await page.reload();
  await expect(offers).toBeChecked();
  await expect(operational).toHaveAttribute("aria-checked", initial!);
  await offers.click();
  await expect(offers).not.toBeChecked();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("region", { name: "Inbox alerts" })).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { signIn } from "./identity-helpers";

test("the release keeps alert preferences without requesting access for a test channel", { tag: "@release" }, async ({ page }) => {
  await signIn(page, process.env.BB02_EMAIL2!);
  await page.goto("/en/inbox");
  await expect(page.getByRole("switch", { name: "Operational alerts" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Operational alerts" })).toHaveAccessibleDescription(/Order acceptance/);
  await expect(page.getByRole("switch", { name: "Promotional offers" })).toHaveAccessibleDescription(/explicit opt-in/);
  await expect(page.getByText("Browser delivery is unavailable. You can still manage preferences and read updates in your inbox.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Enable browser alerts|Send test alert/ })).toHaveCount(0);
});

test("push denial leaves the inbox usable and preferences independent", { tag: "@qa" }, async ({ page }) => {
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
  await expect(enable).toHaveAccessibleDescription(/test channel/);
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

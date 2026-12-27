import { expect, test } from "@playwright/test";
import { VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, trackAdminReads, waitForFontsAndStableLayout } from "./helpers";

const queues = [
  ["orders", "orders", "Operations permission required"],
  ["delivery", "dispatch", "Dispatch access denied"],
  ["support", "support-cases", "Support permission required"],
  ["payments", "payments", "Access denied"],
  ["finance/ledger", "ledger", "Finance access required"],
] as const;

for (const [path, endpoint, deniedTitle] of queues) {
  for (const { lang, theme } of VIEW_MATRIX) {
    test(`staff ${endpoint} - ${lang} - ${theme}`, async ({ page }) => {
      await prepareVisualPage(page, { lang, theme });
      const verifyReads = trackAdminReads(page, endpoint);
      await page.goto(`/admin/${path}`);
      await expect(page.getByText("BB-2026-1041", { exact: true })).toBeVisible();
      await waitForFontsAndStableLayout(page, lang);
      await expect(page).toHaveScreenshot(`staff-${endpoint}-${lang}-${theme}.png`, {
        fullPage: true,
      });
      verifyReads();
    });
  }

  test(`staff ${endpoint} handles access revoked after sign-in`, async ({ page }) => {
    await prepareVisualPage(page, { lang: "en", theme: "light", staffDenied: true });
    const verifyReads = trackAdminReads(page, endpoint);
    await page.goto(`/admin/${path}`);
    await expect(page.getByText(deniedTitle, { exact: true })).toBeVisible();
    await expect(page.getByText("BB-2026-1041", { exact: true })).toHaveCount(0);
    verifyReads();
  });
}

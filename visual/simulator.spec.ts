import { expect, test } from "@playwright/test";
import { VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, waitForFontsAndStableLayout } from "./helpers";

const path = "/payments/simulator/8dd685c6-37ba-44b8-9d30-8d63c770b6f2";
for (const { lang, theme } of VIEW_MATRIX) {
  test(`payment simulator - ${lang} - ${theme}`, async ({ page }) => {
    await prepareVisualPage(page, { lang, theme });
    let reads = 0;
    await page.route(`**/api/v1${path}/session`, async route => {
      reads++;
      await route.fulfill({ json: {
        amount: "107.50", net: "0.00", currency: "ILS",
        method: "electronic", masked_reference: "•••• 4242", provider_status: "pending",
      } });
    });
    await page.goto(`${path}?lang=${lang}&theme=${theme}`);
    const approve = page.getByRole("button", { name: lang === "en" ? "Approve" : "موافقة" });
    await expect(approve).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`payment-simulator-${lang}-${theme}.png`, { fullPage: true });
    await page.keyboard.press("Tab");
    await expect(approve).toBeFocused();
    expect(reads).toBe(1);
  });
}

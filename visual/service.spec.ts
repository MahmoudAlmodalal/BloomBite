import { expect, test } from "@playwright/test";
import { VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, VISUAL_BASE_URL, waitForFontsAndStableLayout } from "./helpers";
import { serviceResponses } from "./service-fixtures";

const screens = [
  ["drivers", "drivers", "rider@bloombite.test"],
  ["refunds", "refunds", "RF-2026-1041"],
  ["cash-reimbursements", "cash-reimbursements", "CR-2026-1041"],
  ["support/detail?reference=SC-91ABA340", "support-cases/detail", "SC-91ABA340"],
  ["support/refunds", "support/refunds", "SC-91ABA340 · BB-2026-1041"],
  ["support/finance-refunds", "support/refunds", "SC-91ABA340 · BB-2026-1041"],
  ["reports", "review-reports", "Yasmin Kitchen · مطبخ الياسمين"],
] as const;

for (const [path, resource, marker] of screens) {
  const name = path.split("?")[0].replace("/", "-");
  for (const { lang, theme } of VIEW_MATRIX) {
    test(`service ${name} - ${lang} - ${theme}`, async ({ page }) => {
      const responses = serviceResponses(lang);
      const resources = path === "support/refunds" ? [resource, "support/refund-options"] as const : [resource] as const;
      await prepareVisualPage(page, {
        lang, theme,
        resources: Object.fromEntries(resources.map(key => ["/staff/" + key, responses[key]])),
      });
      const calls: string[] = [];
      page.on("request", request => {
        const url = new URL(request.url());
        if (url.origin === VISUAL_BASE_URL && url.pathname.startsWith("/api/v1/staff/") &&
            url.pathname !== "/api/v1/staff/overview") {
          calls.push(request.method() + " " + url.pathname.slice("/api/v1/staff/".length));
        }
      });
      await page.goto("/admin/" + path);
      await expect(page.getByText(marker, { exact: true }).first()).toBeVisible();
      await waitForFontsAndStableLayout(page, lang);
      await expect(page).toHaveScreenshot(`service-${name}-${lang}-${theme}.png`, { fullPage: true });
      expect(calls.sort()).toEqual(resources.map(key => "GET " + key).sort());
    });
  }
}

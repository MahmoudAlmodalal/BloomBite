import { expect, test } from "@playwright/test";
import { prepareVisualPage } from "./helpers";
import { createPlatformSession } from "./fixtures";

for (const path of ["finance/settlements/payouts", "support/finance-refunds"]) {
  test(`${path} filter inputs are visible touch targets`, async ({ page }) => {
    const view = { lang: "en", theme: "light" } as const;
    const session = createPlatformSession(view);
    session.grants.find(grant => grant.id === session.grant_id)!.payout_reconcile = true;
    await prepareVisualPage(page, { ...view, resources: { "/auth/session": session } });
    await page.goto("/admin/" + path);
    const inputs = page.locator('main form[method="get"] input');
    await expect(inputs.first()).toBeVisible();
    for (const input of await inputs.all()) {
      const box = await input.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(48);
      await expect(input).not.toHaveCSS("border-top-style", "none");
    }
  });
}

import { expect, test } from "@playwright/test";
import { createPlatformSession, VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, VISUAL_BASE_URL, waitForFontsAndStableLayout } from "./helpers";
import { resolveWorkspaceVisualApiRoute } from "./workspace-fixtures";
import { financeResponses, restaurantName } from "./finance-fixtures";

const screens = [
  ["history", "/admin/finance/history?order=22222222-2222-4222-8222-222222222222", "/staff/finance-history", "PAY-1041"],
  ["terms", "/admin/finance/terms", "/staff/terms", "10.0000%"],
  ["adjustments", "/admin/finance/adjustments", "/staff/adjustments", "BB-2026-1041"],
  ["handovers", "/admin/finance/reconcile/handovers", "/staff/handovers", "BB-2026-1041"],
  ["provider", "/admin/finance/reconcile/provider", "/staff/provider-reconciliation", "PAY-1041"],
  ["batches", "/admin/finance/settlements/batches", "/staff/batches", "Yasmin · دفعة 1041"],
  ["payouts", "/admin/finance/settlements/payouts", "/staff/payouts", "TRANSFER-1041"],
  ["statements", "/workspace/statements", "/workspace/statements", "BB-2026-1041"],
  ["reports", "/admin/finance/reports", "/staff/performance", null],
] as const;

for (const [name, path, resource, marker] of screens) {
  for (const view of VIEW_MATRIX) {
    test(`finance ${name} - ${view.lang} - ${view.theme}`, async ({ page }) => {
      await prepareVisualPage(page, view);
      const session = createPlatformSession(view);
      const grant = session.grants.find(g => g.id === session.grant_id)!;
      grant.cashier = name === "handovers";
      grant.provider_reconcile = name === "provider";
      grant.payout_reconcile = name === "payouts";

      const calls: string[] = [];
      await page.route(url => url.origin === VISUAL_BASE_URL && url.pathname.startsWith("/api/v1/"), async route => {
        const request = route.request();
        const url = new URL(request.url());
        const endpoint = url.pathname.slice("/api/v1".length);
        calls.push(request.method() + " " + endpoint);
        const workspace = name === "statements"
          ? resolveWorkspaceVisualApiRoute(url.pathname, url.searchParams, { ...view, role: "restaurant" }, request.method())
          : null;
        if (workspace) return route.fulfill({ status: workspace.status, json: workspace.body });
        if (endpoint === "/auth/session") return route.fulfill({ json: session });
        if (Object.hasOwn(financeResponses, endpoint)) {
          return route.fulfill({ json: financeResponses[endpoint as keyof typeof financeResponses] });
        }
        await route.fallback();
      });

      await page.goto(path);
      await expect(page.getByText(marker ?? restaurantName[view.lang]).first()).toBeVisible();
      if (name === "history") {
        await expect(page.getByText(view.lang === "ar" ? "تم التوصيل" : "Delivered", { exact: true }).first()).toBeVisible();
        await expect(page.getByText(view.lang === "ar" ? "مدفوع" : "Paid", { exact: true }).first()).toBeVisible();
      }
      await waitForFontsAndStableLayout(page, view.lang);
      await expect(page).toHaveScreenshot(`finance-${name}-${view.lang}-${view.theme}.png`, { fullPage: true });
      const expected = ["/auth/session", name === "statements" ? "/workspace" : "/staff/overview", resource];
      if (name === "terms") expected.push("/staff/terms/orders");
      expect(calls.sort()).toEqual(expected.map(endpoint => "GET " + endpoint).sort());
    });
  }
}

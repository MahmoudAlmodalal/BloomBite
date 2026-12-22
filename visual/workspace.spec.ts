import { expect, test, type Page } from "@playwright/test";
import { VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, VISUAL_BASE_URL, waitForFontsAndStableLayout } from "./helpers";
import {
  resolveWorkspaceVisualApiRoute,
  type WorkspaceVisualRole,
  type WorkspaceVisualRouteOptions,
} from "./workspace-fixtures";

type WorkspaceScreen = {
  key: "menu" | "kitchen" | "zones" | "balance";
  path: string;
  role: WorkspaceVisualRole;
  assertLoaded: (page: Page, en: boolean) => Promise<void>;
};

const WORKSPACE_SCREENS: readonly WorkspaceScreen[] = [
  {
    key: "menu",
    path: "/workspace/menu",
    role: "restaurant",
    assertLoaded: async (page, en) => {
      await expect(
        page.getByRole("heading", {
          name: en ? "Menu and service operations" : "إدارة القائمة والتشغيل",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: en ? "Edit menu" : "تعديل القائمة" })).toBeVisible();
      await expect(
        page.getByRole("button", { name: en ? "Pause ordering" : "إيقاف الطلبات مؤقتًا" }),
      ).toBeVisible();
      await expect(page.getByText(en ? "Opening hours" : "ساعات العمل", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: en ? "Mark sold out" : "تحديد كنافد" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: en ? "Restore stock" : "إعادة التوفير" }),
      ).toBeVisible();
    },
  },
  {
    key: "kitchen",
    path: "/workspace/kitchen",
    role: "restaurant",
    assertLoaded: async (page, en) => {
      await expect(
        page.getByRole("heading", {
          name: en ? "Kitchen queue" : "قائمة طلبات المطبخ",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: en ? "Incoming order alerts" : "تنبيهات الطلبات الواردة" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: en ? "Open order" : "فتح الطلب" })).toBeVisible();
      await expect(page.getByText("BB-2026-1041", { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: en ? "Accept" : "قبول", exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: en ? "Mark ready for pickup" : "تحديد كجاهز للاستلام" }),
      ).toBeVisible();
      await expect(page.getByText("4829", { exact: true })).toBeVisible();
    },
  },
  {
    key: "zones",
    path: "/workspace/zones",
    role: "restaurant",
    assertLoaded: async (page, en) => {
      const oldCity = page.getByRole("combobox", { name: en ? "Old City" : "البلدة القديمة" });
      const eastQuarter = page.getByRole("combobox", {
        name: en ? "East Quarter" : "الحي الشرقي",
      });
      await expect(oldCity).toBeVisible();
      await expect(oldCity).toHaveValue("merchant");
      await expect(eastQuarter).toBeVisible();
      await expect(eastQuarter).toHaveValue("");
      await expect(
        page.getByRole("button", { name: en ? "Save delivery" : "حفظ التوصيل" }).first(),
      ).toBeVisible();
    },
  },
  {
    key: "balance",
    path: "/workspace/balance",
    role: "driver",
    assertLoaded: async (page, en) => {
      await expect(page.getByRole("button", { name: en ? "Apply" : "تطبيق" })).toBeVisible();
      await expect(page.getByText(en ? "Totals · ILS" : "الإجماليات · ILS")).toBeVisible();
      await expect(page.getByText("ORD-1001", { exact: true })).toBeVisible();
      await expect(page.getByText("ORD-2001", { exact: true })).toBeVisible();
      await expect(page.getByText(en ? "Pending" : "معلق", { exact: true })).toBeVisible();
    },
  },
];

async function prepareWorkspaceVisualPage(
  page: Page,
  options: WorkspaceVisualRouteOptions,
): Promise<void> {
  await prepareVisualPage(page, { lang: options.lang, theme: options.theme });
  await page.route(
    url => url.origin === VISUAL_BASE_URL && url.pathname.startsWith("/api/v1/"),
    async route => {
      const parsed = new URL(route.request().url());
      const response = resolveWorkspaceVisualApiRoute(
        parsed.pathname,
        parsed.searchParams,
        options,
        route.request().method(),
      );
      if (!response) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: response.status,
        contentType: "application/json",
        headers: { "cache-control": "no-store" },
        body: JSON.stringify(response.body),
      });
    },
  );
}

for (const screen of WORKSPACE_SCREENS) {
  for (const { lang, theme } of VIEW_MATRIX) {
    test(`workspace ${screen.key} - ${lang} - ${theme}`, async ({ page }) => {
      await prepareWorkspaceVisualPage(page, { lang, theme, role: screen.role });
      await page.goto(screen.path);
      await screen.assertLoaded(page, lang === "en");
      await waitForFontsAndStableLayout(page, lang);
      await expect(page).toHaveScreenshot(`workspace-${screen.key}-${lang}-${theme}.png`, {
        fullPage: true,
      });
    });
  }
}

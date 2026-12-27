import { expect, test } from "@playwright/test";
import { RESTAURANT_IDS, VIEW_MATRIX } from "./fixtures";
import { prepareVisualPage, trackAdminReads, waitForFontsAndStableLayout } from "./helpers";

test("workspace label stays visible beside sign out on narrow screens", async ({ page }) => {
  await prepareVisualPage(page, { lang: "en", theme: "light" });
  await page.goto("/admin");
  await expect(page.getByText("ops.reviewer@bloombite.test")).toBeVisible();
  const header = page.getByRole("banner");
  const label = header.getByText("Platform", { exact: true });
  const signOut = header.getByRole("button", { name: "Sign out" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await waitForFontsAndStableLayout(page, "en");
    await expect(label).toBeInViewport();
    await expect(signOut).toBeInViewport();
    const tag = await label.boundingBox();
    const button = await signOut.boundingBox();
    expect(tag!.x + tag!.width).toBeLessThanOrEqual(button!.x);
  }
});

for (const { lang, theme } of VIEW_MATRIX) {
  const en = lang === "en";

  for (const [route, heading, ready, endpoint] of [
    ["staff", en ? "Platform staff" : "فريق المنصة", "support.agent@bloombite.test", "team"],
    ["audit", en ? "Platform audit history" : "سجل تدقيق المنصة", "HTTP 404", "audit"],
    ["customers", en ? "Customer lookup" : "البحث عن عميل", ""],
    ["restaurants/drafts", en ? "New private restaurant" : "مطعم خاص جديد", ""],
  ]) {
    test(`${route} - ${lang} - ${theme}`, async ({ page }) => {
      await prepareVisualPage(page, { lang, theme });
      const verifyReads = trackAdminReads(page, endpoint);
      await page.goto("/admin/" + route);
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      if (ready) await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
      await waitForFontsAndStableLayout(page, lang);
      await expect(page).toHaveScreenshot(`${route.replace("/", "-")}-${lang}-${theme}.png`, {
        fullPage: true,
      });
      verifyReads();
    });
  }

  test(`admin overview - ${lang} - ${theme}`, async ({ page }) => {
    await prepareVisualPage(page, { lang, theme });
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: en ? "Admin overview" : "لوحة الإدارة" })).toBeVisible();
    await expect(page.getByText("ops.reviewer@bloombite.test")).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`admin-overview-${lang}-${theme}.png`, { fullPage: true });
  });

  test(`onboarding queue - ${lang} - ${theme}`, async ({ page }) => {
    await prepareVisualPage(page, { lang, theme });
    await page.goto("/admin/restaurants");
    await expect(
      page.getByRole("heading", {
        name: en ? "Restaurant onboarding queue" : "قائمة مراجعة تسجيل المطاعم",
      }),
    ).toBeVisible();
    await expect(page.getByText("1 / 3")).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`onboarding-queue-${lang}-${theme}.png`, { fullPage: true });
  });

  test(`onboarding detail - ${lang} - ${theme}`, async ({ page }) => {
    await prepareVisualPage(page, { lang, theme });
    const verifyReads = trackAdminReads(page, `restaurants/${RESTAURANT_IDS.yasmin}`);
    await page.goto(`/admin/restaurants/${RESTAURANT_IDS.yasmin}`);
    await expect(page.getByText("owner@yasmin-kitchen.test").first()).toBeVisible();
    await expect(page.getByText("+970599100001")).toBeVisible();
    await expect(page.getByText("MISSING_DELIVERY_ZONE")).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`onboarding-detail-${lang}-${theme}.png`, {
      fullPage: true,
    });
    verifyReads();
  });
}

for (const { lang, theme } of [
  { lang: "ar" as const, theme: "light" as const },
  { lang: "en" as const, theme: "dark" as const },
]) {
  const en = lang === "en";

  test(`admin overview empty state - ${lang} - ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Empty state baseline captured on desktop.");
    await prepareVisualPage(page, { lang, theme, overviewMode: "empty" });
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", {
        name: en ? "No platform tools assigned" : "لا توجد أدوات منصة مخصّصة",
      }),
    ).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`admin-overview-empty-${lang}-${theme}.png`, {
      fullPage: true,
    });
  });

  test(`onboarding queue error state - ${lang} - ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Error state baseline captured on desktop.");
    await prepareVisualPage(page, { lang, theme, queueMode: "error" });
    await page.goto("/admin/restaurants");
    await expect(
      page.getByRole("heading", {
        name: en ? "Unable to load restaurants" : "تعذّر تحميل المطاعم",
      }),
    ).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`onboarding-queue-error-${lang}-${theme}.png`, {
      fullPage: true,
    });
  });
}

for (const { lang, theme } of [
  { lang: "ar" as const, theme: "dark" as const },
  { lang: "en" as const, theme: "light" as const },
]) {
  const en = lang === "en";

  test(`admin overview error state - ${lang} - ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Error state baseline captured on desktop.");
    await prepareVisualPage(page, { lang, theme, overviewMode: "error" });
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", {
        name: en ? "Unable to load admin workspace" : "تعذّر تحميل لوحة الإدارة",
      }),
    ).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`admin-overview-error-${lang}-${theme}.png`, {
      fullPage: true,
    });
  });

  test(`onboarding queue empty state - ${lang} - ${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "Empty state baseline captured on desktop.");
    await prepareVisualPage(page, { lang, theme, queueMode: "empty" });
    await page.goto("/admin/restaurants");
    await expect(
      page.getByRole("heading", {
        name: en ? "No restaurants match this filter" : "لا توجد مطاعم تطابق هذا الفلتر",
      }),
    ).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`onboarding-queue-empty-${lang}-${theme}.png`, {
      fullPage: true,
    });
  });
}

for (const { lang, theme, projects } of [
  { lang: "ar" as const, theme: "light" as const, projects: ["phone", "desktop"] },
  { lang: "en" as const, theme: "dark" as const, projects: ["tablet", "desktop"] },
]) {
  const en = lang === "en";

  test(`mixed-direction amounts and wide table - ${lang} - ${theme}`, async ({ page }, testInfo) => {
    test.skip(
      !projects.includes(testInfo.project.name),
      `Captured at ${projects.join(", ")}.`,
    );
    await prepareVisualPage(page, { lang, theme });
    await page.goto(`/design-system?lang=${lang}&theme=${theme}&state=ready`);
    await expect(
      page.getByRole("heading", {
        name: en ? "Settlement batch review" : "مراجعة دفعة التسوية",
      }),
    ).toBeVisible();
    await waitForFontsAndStableLayout(page, lang);
    await expect(page).toHaveScreenshot(`amounts-table-${lang}-${theme}.png`, {
      fullPage: true,
    });
  });
}

test("destructive confirm dialog", async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  test.skip(project !== "phone" && project !== "desktop", "Dialog captured at phone and desktop.");
  const lang = project === "phone" ? "ar" : "en";
  const theme = project === "phone" ? "light" : "dark";
  const en = lang === "en";

  await prepareVisualPage(page, { lang, theme });
  await page.goto(`/design-system?lang=${lang}&theme=${theme}&state=ready`);
  await page.getByRole("button", { name: en ? "Hold payout" : "تعليق الدفعة" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await waitForFontsAndStableLayout(page, lang);
  await expect(page).toHaveScreenshot(`dialog-confirm-${lang}-${theme}.png`, {
    fullPage: false,
  });
});

test("mobile navigation drawer dialog", async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  test.skip(project !== "phone" && project !== "tablet", "Drawer only exists below desktop.");
  const lang = project === "phone" ? "ar" : "en";
  const theme = project === "phone" ? "dark" : "light";
  const en = lang === "en";

  await prepareVisualPage(page, { lang, theme });
  await page.goto("/admin");
  await page
    .getByRole("button", { name: en ? "Open navigation menu" : "فتح قائمة التنقل" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await waitForFontsAndStableLayout(page, lang);
  await expect(page).toHaveScreenshot(`dialog-nav-drawer-${lang}-${theme}.png`, {
    fullPage: false,
  });
});

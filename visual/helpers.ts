import { expect, type Page } from "@playwright/test";
import {
  FIXED_NOW_ISO,
  MUTATION_CSS,
  isVisualMutationEnabled,
  resolveVisualApiRoute,
  type VisualApiRouteOptions,
  type VisualLang,
} from "./fixtures";

export const VISUAL_BASE_URL = "http://127.0.0.1:3310";

const FREEZE_MOTION_CSS = `
*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0s !important;
  transition-delay: 0s !important;
  scroll-behavior: auto !important;
  caret-color: transparent !important;
}
`;

export async function prepareVisualPage(
  page: Page,
  options: VisualApiRouteOptions,
): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW_ISO);

  await page.route("**/*", async route => {
    const rawUrl = route.request().url();
    if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) {
      await route.continue();
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      await route.abort();
      return;
    }

    if (parsed.origin !== VISUAL_BASE_URL) {
      await route.abort();
      return;
    }

    if (parsed.pathname.startsWith("/api/v1/")) {
      const response = resolveVisualApiRoute(parsed.pathname, options);
      await route.fulfill({
        status: response.status,
        contentType: "application/json",
        headers: { "cache-control": "no-store" },
        body: JSON.stringify(response.body),
      });
      return;
    }

    await route.continue();
  });
}

export async function waitForFontsAndStableLayout(
  page: Page,
  lang: VisualLang,
): Promise<void> {
  await page.addStyleTag({ content: FREEZE_MOTION_CSS });

  if (isVisualMutationEnabled(process.env)) {
    await page.addStyleTag({ content: MUTATION_CSS });
  }

  const loadedFamilies = await page.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(document.fonts)
      .filter(font => font.status === "loaded")
      .map(font => font.family.replace(/['"]/g, "").trim());
  });

  const normalized = new Set(loadedFamilies.map(family => family.toLowerCase()));
  const hasInter = Array.from(normalized).some(family => family.includes("inter"));
  expect(hasInter, `Expected Inter webfont to load; got [${loadedFamilies.join(", ")}]`).toBe(true);

  if (lang === "ar") {
    const hasCairo = Array.from(normalized).some(family => family.includes("cairo"));
    expect(hasCairo, `Expected Cairo webfont to load; got [${loadedFamilies.join(", ")}]`).toBe(
      true,
    );
  }

  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `Horizontal overflow detected (${overflow.scrollWidth}px > ${overflow.innerWidth}px)`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

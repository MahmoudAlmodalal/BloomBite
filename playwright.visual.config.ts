import { defineConfig } from "@playwright/test";

const BASE_URL = "http://127.0.0.1:3310";

export default defineConfig({
  testDir: "./visual",
  testMatch: "*.spec.ts",
  snapshotPathTemplate: "{testDir}/baselines/{projectName}/{arg}{ext}",
  outputDir: "./test-results/visual",
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 45_000,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report/visual" }], ["github"]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report/visual" }]],
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      maxDiffPixelRatio: 0.002,
      threshold: 0.1,
    },
  },
  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    timezoneId: "UTC",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
    screenshot: "off",
    trace: "retain-on-failure",
    launchOptions: {
      args: ["--font-render-hinting=none", "--disable-lcd-text"],
    },
  },
  projects: [
    {
      name: "phone",
      grepInvert: /@desktopOnly|@noPhone/,
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "tablet",
      grepInvert: /@desktopOnly|@noTablet/,
      use: {
        viewport: { width: 768, height: 1024 },
        isMobile: false,
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      grepInvert: /@noDesktop/,
      use: {
        viewport: { width: 1440, height: 900 },
        isMobile: false,
        hasTouch: false,
      },
    },
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3310",
    url: `${BASE_URL}/design-system`,
    reuseExistingServer: process.env.VISUAL_REUSE_SERVER === "1",
    timeout: 60_000,
    env: {
      // Loopback sentinel: visual tests intercept every /api/v1/* call in-browser.
      IDENTITY_API_BASE_URL: "http://127.0.0.1:3311",
      CATALOG_API_BASE_URL: "http://127.0.0.1:3311",
    },
  },
});

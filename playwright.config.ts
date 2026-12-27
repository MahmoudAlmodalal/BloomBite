import { defineConfig } from "@playwright/test";

const dev = process.env.E2E_DEV === "1";

export default defineConfig({
  testDir: "./e2e",
  testIgnore: "identity*.spec.ts",
  grepInvert: process.env.NEXT_PUBLIC_BB_QA_PREVIEWS === "1" ? /@release/ : /@qa/,
  // Next reads from one loopback catalog. Each test owns that server in turn.
  workers: 1,
  timeout: dev ? 60_000 : 30_000,
  use: { baseURL: "http://127.0.0.1:3110" },
  webServer: {
    command: `npm run ${dev ? "dev" : "start"} -- --hostname 127.0.0.1 --port 3110`,
    port: 3110,
    env: { CATALOG_API_BASE_URL: "http://127.0.0.1:3111" },
  },
});

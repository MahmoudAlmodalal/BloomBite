import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";

process.env.BB02_EMAIL = "first@example.test";
process.env.BB02_EMAIL2 = "second@example.test";
process.env.BB02_MAIL_KEY ??= randomBytes(32).toString("hex");
process.env.BB02_PASSWORD ??= randomBytes(20).toString("hex");

export default defineConfig({
  testDir: "./e2e",
  testMatch: "identity*.spec.ts",
  workers: 1,
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:3210" },
  webServer: [
    {
      command: "cd backend && .venv/bin/python -m scripts.identity_browser",
      url: "http://127.0.0.1:3211/health/ready",
      gracefulShutdown: { signal: "SIGTERM", timeout: 10000 },
    },
    {
      command: `npm run ${process.env.E2E_DEV ? "dev" : "start"} -- --hostname 127.0.0.1 --port 3210`,
      port: 3210,
      env: {
        DASHBOARD_RESTAURANTS: "legacy",
        IDENTITY_API_BASE_URL: "http://127.0.0.1:3211",
        CATALOG_API_BASE_URL: "http://127.0.0.1:3211",
      },
    },
    ...process.env.E2E_DEV ? [] : [{
      command: "npm run start -- --hostname 127.0.0.1 --port 3212",
      port: 3212,
      env: {
        DASHBOARD_RESTAURANTS: "next",
        IDENTITY_API_BASE_URL: "http://127.0.0.1:3211",
      },
    }],
  ],
});

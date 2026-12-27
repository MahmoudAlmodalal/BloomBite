import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";

process.env.BB02_EMAIL = "first@example.test";
process.env.BB02_EMAIL2 = "second@example.test";
process.env.BB02_MAIL_KEY ??= randomBytes(32).toString("hex");
process.env.BB02_PASSWORD ??= randomBytes(20).toString("hex");

export default defineConfig({
  testDir: "./e2e",
  testMatch: "identity*.spec.ts",
  grepInvert: process.env.NEXT_PUBLIC_BB_QA_PREVIEWS === "1" ? /@release/ : /@qa/,
  workers: 1,
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:3210" },
  webServer: [
    {
      command: "cd backend && .venv/bin/python -m scripts.identity_browser",
      timeout: 180_000,
      url: "http://127.0.0.1:3211/health/ready",
      gracefulShutdown: { signal: "SIGTERM", timeout: 10000 },
    },
    {
      command: `npm run ${process.env.E2E_DEV ? "dev" : "start"} -- --hostname 127.0.0.1 --port 3210`,
      port: 3210,
      env: {
        IDENTITY_API_BASE_URL: "http://127.0.0.1:3211",
        CATALOG_API_BASE_URL: "http://127.0.0.1:3211",
      },
    },
  ],
});

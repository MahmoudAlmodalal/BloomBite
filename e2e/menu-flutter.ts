import { execFileSync } from "node:child_process";
import { test } from "@playwright/test";

// Reopen the same disposable PostgreSQL-backed menu in Flutter while the
// browser session is paused at a known point in publication.
export function verifyFlutter(phase: string) {
  if (process.env.BB_LIVE_FLUTTER !== "1") return;
  test.setTimeout(480_000);
  execFileSync("flutter", ["test", "--no-pub", "--reporter", "expanded", "test/catalog_live_test.dart"], {
    cwd: "mobile",
    env: { ...process.env, BB_LIVE_PHASE: phase, BB_LIVE_OLIVE: "1" },
    stdio: "inherit",
    timeout: 180_000,
  });
}

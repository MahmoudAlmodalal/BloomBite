import { expect, test, type Page, type Request, type Response } from "@playwright/test";
import {
  QUEUE_BUDGETS,
  evaluateRequestBudget,
  type JourneyBudgetObservation,
} from "../src/components/dashboard/reads";
import { authenticator, button } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

async function triggerFixture(page: Page, action: string) {
  const response = await page.request.post(`http://127.0.0.1:3211/fixtures/${action}`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect(response.status()).toBe(204);
}

function canonicalRequestKey(urlString: string): string {
  const url = new URL(urlString);
  const sorted = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const qs = new URLSearchParams(sorted).toString();
  return qs ? `${url.pathname}?${qs}` : url.pathname;
}

function createJourneyRecorder(page: Page) {
  const inFlight = new Map<string, number>();
  let sessionRequests = 0;
  let overviewRequests = 0;
  let queueRequests = 0;
  let detailRequests = 0;
  let totalReadRequests = 0;
  let duplicateInFlightRequests = 0;
  let maxQueueItemsReturned = 0;
  let maxQueueResponseBytes = 0;
  let maxDetailResponseBytes = 0;
  let maxOverviewResponseBytes = 0;
  let totalResponseBytes = 0;
  let active = false;
  const duplicateKeys: string[] = [];

  const classify = (urlString: string): "session" | "overview" | "queue" | "detail" | null => {
    const pathname = new URL(urlString).pathname;
    if (pathname === "/api/v1/auth/session") return "session";
    if (pathname === "/api/v1/staff/overview") return "overview";
    if (pathname === "/api/v1/staff/restaurants") return "queue";
    if (/^\/api\/v1\/staff\/restaurants\/[0-9a-f-]+$/i.test(pathname)) return "detail";
    return null;
  };

  const onRequest = (req: Request) => {
    if (!active || req.method() !== "GET") return;
    const kind = classify(req.url());
    if (!kind) return;

    const key = canonicalRequestKey(req.url());
    const count = inFlight.get(key) ?? 0;
    if (count > 0) {
      duplicateInFlightRequests += 1;
      duplicateKeys.push(key);
    }
    inFlight.set(key, count + 1);

    totalReadRequests += 1;
    if (kind === "session") sessionRequests += 1;
    if (kind === "overview") overviewRequests += 1;
    if (kind === "queue") queueRequests += 1;
    if (kind === "detail") detailRequests += 1;
  };

  const finishInFlight = (req: Request) => {
    if (!active || req.method() !== "GET") return;
    if (!classify(req.url())) return;
    const key = canonicalRequestKey(req.url());
    const count = inFlight.get(key) ?? 0;
    if (count <= 1) inFlight.delete(key);
    else inFlight.set(key, count - 1);
  };

  const onResponse = async (res: Response) => {
    const req = res.request();
    if (!active || req.method() !== "GET") return;
    const kind = classify(req.url());
    if (!kind) return;
    const body = await res.body().catch(() => null);
    if (!body) return;
    const bytes = body.byteLength;
    totalResponseBytes += bytes;
    if (kind === "overview") {
      maxOverviewResponseBytes = Math.max(maxOverviewResponseBytes, bytes);
    } else if (kind === "detail") {
      maxDetailResponseBytes = Math.max(maxDetailResponseBytes, bytes);
    } else if (kind === "queue") {
      maxQueueResponseBytes = Math.max(maxQueueResponseBytes, bytes);
      try {
        const parsed = JSON.parse(body.toString("utf8")) as { items?: unknown[] };
        if (Array.isArray(parsed.items)) {
          maxQueueItemsReturned = Math.max(maxQueueItemsReturned, parsed.items.length);
        }
      } catch {
        /* Non-JSON body checked by OpenAPI tests. */
      }
    }
  };

  page.on("request", onRequest);
  page.on("requestfinished", finishInFlight);
  page.on("requestfailed", finishInFlight);
  page.on("response", res => {
    void onResponse(res);
  });

  return {
    start() {
      active = true;
    },
    stop() {
      active = false;
    },
    snapshot(): JourneyBudgetObservation & { duplicateKeys: string[] } {
      return {
        sessionRequests,
        overviewRequests,
        queueRequests,
        detailRequests,
        totalReadRequests,
        duplicateInFlightRequests,
        maxQueueItemsReturned,
        maxQueueResponseBytes,
        maxDetailResponseBytes,
        maxOverviewResponseBytes,
        totalResponseBytes,
        duplicateKeys,
      };
    },
  };
}

async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  lang: "en" | "ar" = "en",
  onBeforeEnter?: () => void,
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true }).fill(email);
  await page.getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  const workspaceSelected = page.waitForResponse(
    res => res.url().includes("/api/v1/workspace/select") && res.status() === 200,
  );
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  await workspaceSelected;
  onBeforeEnter?.();
}

test("seeded onboarding queue journey stays within numeric request, byte, and duplicate budgets", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-onboarding-queue");

  const recorder = createJourneyRecorder(page);
  await signInAndVerifyMfa(
    page,
    "budget-reviewer@example.test",
    "/admin/restaurants",
    "en",
    () => recorder.start(),
  );

  await expect(page.getByRole("heading", { name: "Restaurant onboarding queue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();

  await page.getByLabel("Per page").selectOption("10");
  await page.getByLabel("Review status").selectOption("draft");
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page_size=10");
  await expect(page.getByRole("link", { name: "Queue Draft 00" })).toBeVisible();

  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page=2&page_size=10");
  await expect(page.getByRole("link", { name: "Queue Draft 10" })).toBeVisible();

  await page.getByRole("link", { name: "Queue Draft 10" }).click();
  await expect(page.getByRole("heading", { name: "Queue Draft 10" })).toBeVisible();
  await expect(page.getByText("draft-10@example.test")).toBeVisible();

  await page.getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page=2&page_size=10");
  await expect(page.getByRole("link", { name: "Queue Draft 10" })).toBeVisible();

  // Wait briefly for response body collectors to finish before evaluating.
  await page.waitForTimeout(100);
  recorder.stop();
  const observation = recorder.snapshot();
  const result = evaluateRequestBudget(observation, QUEUE_BUDGETS);

  await testInfo.attach("queue-budget-report", {
    body: JSON.stringify({ budgets: QUEUE_BUDGETS, observation, result }, null, 2),
    contentType: "application/json",
  });
  console.log("Queue journey budget report:", JSON.stringify({ observation, result }));

  expect(result.violations, JSON.stringify(observation)).toEqual([]);
  expect(result.ok).toBe(true);

  // Confirm budget check FAILS on injected overfetching and duplicate requests.
  const injectedOverfetch = evaluateRequestBudget(
    {
      ...observation,
      duplicateInFlightRequests: 1,
      maxQueueItemsReturned: QUEUE_BUDGETS.maxQueuePageSize + 1,
      maxQueueResponseBytes: QUEUE_BUDGETS.maxQueueResponseBytes + 512,
    },
    QUEUE_BUDGETS,
  );
  expect(injectedOverfetch.ok).toBe(false);
  expect(injectedOverfetch.violations.length).toBeGreaterThanOrEqual(3);
});

test("superseded searches are cancelled and private queue results never leak across identities", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-onboarding-queue");

  await signInAndVerifyMfa(page, "budget-stale@example.test", "/admin/restaurants", "en");
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();

  // Hold slow draft search, switch to submitted, confirm draft is aborted or ignored.
  let draftAborted = false;
  let markDraftSeen!: () => void;
  const draftSeen = new Promise<void>(resolve => {
    markDraftSeen = resolve;
  });
  let releaseDraft!: () => void;
  const draftGate = new Promise<void>(resolve => {
    releaseDraft = resolve;
  });
  page.on("requestfailed", req => {
    if (req.url().includes("/api/v1/staff/restaurants?state=draft")) {
      draftAborted = true;
    }
  });
  await page.route("**/api/v1/staff/restaurants?state=draft*", async route => {
    markDraftSeen();
    await draftGate;
    await route
      .fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              slug: "stale-budget-draft",
              name_en: "STALE BUDGET DRAFT",
              name_ar: "مسودة قديمة",
              title: "STALE BUDGET DRAFT",
              state: "draft",
              state_label: "Draft",
              published: false,
              suspended: false,
              updated_at: "2026-12-20T00:00:00Z",
            },
          ],
          page: 1,
          page_size: 30,
          total_count: 1,
          total_pages: 1,
          has_next: false,
          has_previous: false,
          state: "draft",
          states: [],
        }),
      })
      .catch(() => {
        draftAborted = true;
      });
  });

  await page.goto("/admin/restaurants?state=draft");
  await draftSeen;
  await page.getByLabel("Review status").selectOption("submitted");
  await button(page, "Apply filter").click();
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();
  releaseDraft();
  await page.waitForTimeout(250);
  await expect(page.getByText("STALE BUDGET DRAFT")).toHaveCount(0);
  expect(draftAborted).toBe(true);
  await page.unroute("**/api/v1/staff/restaurants?state=draft*");

  // Second isolated session (Arabic ops reviewer) must never see EN private results.
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  try {
    await signInAndVerifyMfa(otherPage, "budget-ar@example.test", "/admin/restaurants", "ar");
    await expect(otherPage.getByRole("link", { name: "طلب مرسل 00" })).toBeVisible();
    await expect(otherPage.getByText("Queue Submitted 00")).toHaveCount(0);
  } finally {
    await otherContext.close();
  }
});

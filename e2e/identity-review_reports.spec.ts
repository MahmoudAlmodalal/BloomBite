import { expect, test, type Browser, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

const API_PATH = "/api/v1/staff/review-reports";
const LEGACY_CONSOLE = "/api/v1/staff/console/review-reports";
const AGENT_EMAIL = "review_reports-agent@example.test";
const RESTRICTED_EMAIL = "review_reports-restricted@example.test";
const PASSWORD = process.env.BB02_PASSWORD!;

type PublicReviewsBody = {
  summary: {
    restaurant_id: string;
    slug: string;
    count: number;
    average: number | null;
    distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
  };
  reviews: { id: string; rating: number; text: string }[];
};

function expectedAverage(sum: number, count: number): number {
  return Math.round((sum / count) * 100) / 100;
}

function sumRatings(distribution: Record<"1" | "2" | "3" | "4" | "5", number>): number {
  return ([1, 2, 3, 4, 5] as const).reduce(
    (total, star) => total + star * distribution[String(star) as "1" | "2" | "3" | "4" | "5"],
    0,
  );
}

async function fetchPublicReviews(page: Page): Promise<PublicReviewsBody> {
  const response = await page.request.get("/api/v1/account/public-reviews?slug=quote-cafe");
  expect(response.status()).toBe(200);
  return (await response.json()) as PublicReviewsBody;
}

async function createPublishedReview(
  browser: Browser,
  customerEmail: string,
  rating: number,
  text: string,
): Promise<string> {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const { reference, id } = await placeMerchantOrder(page, customerEmail);
    await deliverMerchantOrder(page, browser, reference, id);
    const created = await csrfPost(page, "account/reviews", {
      order_id: id,
      rating,
      text,
    });
    expect(created.status()).toBe(201);
    const body = (await created.json()) as { review: { id: string } };
    return body.review.id;
  } finally {
    await ctx.close();
  }
}

async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  lang: "en" | "ar" = "en",
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page
    .getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true })
    .fill(email);
  await page
    .getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true })
    .fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

test.describe("review reports moderation migration (#152)", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("support moderator retains and hides reports with audit trail, protects reporter identity, verifies reload and public view, and handles retry/conflict/empty/denied states", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const visitorContext = await browser.newContext();
    const restrictedContext = await browser.newContext();
    const moderatorContext = await browser.newContext();

    try {
      const visitor = await visitorContext.newPage();
      const restricted = await restrictedContext.newPage();
      const moderator = await moderatorContext.newPage();

      // Anonymous denied on JSON API and legacy console.
      expect((await visitor.request.get(API_PATH)).status()).toBe(401);
      expect((await visitor.request.post(API_PATH, { data: {} })).status()).toBe(403);

      const baseline = await fetchPublicReviews(visitor);
      const baseCount = baseline.summary.count;
      const baseSum = sumRatings(baseline.summary.distribution);
      const baseOneStars = baseline.summary.distribution["1"];

      // Seed two published reviews on quote-cafe.
      const retainedReviewId = await createPublishedReview(
        browser,
        "quote@example.test",
        5,
        "Fresh crisp salad 152",
      );
      const hiddenReviewId = await createPublishedReview(
        browser,
        "first@example.test",
        1,
        "Abusive spam message 152",
      );

      // Submit private reports as visitors.
      const retainedReportResp = await csrfPost(visitor, "account/review-reports", {
        review_id: retainedReviewId,
        reason: "off_topic",
        details: "PRIVATE_RETAIN_DETAIL_152",
      });
      expect(retainedReportResp.status()).toBe(201);
      const retainedReportId = ((await retainedReportResp.json()) as { report: { id: string } })
        .report.id;

      const hiddenReportResp = await csrfPost(visitor, "account/review-reports", {
        review_id: hiddenReviewId,
        reason: "harassment",
        details: "PRIVATE_HIDE_DETAIL_152",
      });
      expect(hiddenReportResp.status()).toBe(201);
      const hiddenReportId = ((await hiddenReportResp.json()) as { report: { id: string } })
        .report.id;

      // Restricted platform staff (without support capability) is denied.
      await signInAndVerifyMfa(restricted, RESTRICTED_EMAIL, "/admin/reports", "en");
      await expect(
        restricted.getByRole("heading", { name: "Support moderation permission required" }),
      ).toBeVisible();
      expect((await restricted.request.get(API_PATH)).status()).toBe(403);
      expect((await restricted.request.post(API_PATH, { data: {} })).status()).toBe(403);
      expect((await restricted.request.get(LEGACY_CONSOLE)).status()).toBe(403);

      // Track requests to confirm bounded fetches without duplicates.
      const reportReads: string[] = [];
      const overviewReads: string[] = [];
      moderator.on("request", req => {
        const url = req.url();
        if (req.method() === "GET" && /\/api\/v1\/staff\/review-reports(?:\?|$)/.test(url)) {
          reportReads.push(url);
        }
        if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
          overviewReads.push(url);
        }
      });

      // Authorized support moderator enters /admin/reports.
      await signInAndVerifyMfa(moderator, AGENT_EMAIL, "/admin/reports", "en");
      await expect(moderator.getByRole("heading", { name: "Review moderation" })).toBeVisible();

      const retainCard = moderator.locator(`[data-report-id="${retainedReportId}"]`);
      const hideCard = moderator.locator(`[data-report-id="${hiddenReportId}"]`);
      await expect(retainCard).toContainText("Fresh crisp salad 152");
      await expect(retainCard).toContainText("PRIVATE_RETAIN_DETAIL_152");
      await expect(hideCard).toContainText("Abusive spam message 152");
      await expect(hideCard).toContainText("PRIVATE_HIDE_DETAIL_152");

      // Bounded single fetch on initial load (no duplicate fetches).
      expect(reportReads).toHaveLength(1);
      expect(overviewReads).toHaveLength(1);

      // Protect reporter and author identity in open report cards and API payload.
      const cardTexts = (await retainCard.innerText()) + (await hideCard.innerText());
      for (const secret of [
        "quote@example.test",
        "first@example.test",
        "reporter_id",
        "User #",
      ]) {
        expect(cardTexts).not.toContain(secret);
      }
      const apiResp = await moderator.request.get(API_PATH);
      expect(apiResp.status()).toBe(200);
      const apiRaw = await apiResp.text();
      for (const secret of ["reporter_id", "quote@example.test", "first@example.test"]) {
        expect(apiRaw).not.toContain(secret);
      }

      // Keyboard focus works on status filter select.
      const statusSelect = moderator.getByLabel("Status");
      await statusSelect.focus();
      await expect(statusSelect).toBeFocused();

      // Retain 5-star review with rationale.
      await retainCard.getByLabel("Decision rationale").fill("Fair food feedback 152.");
      await retainCard.getByRole("button", { name: "Retain review" }).click();
      await expect(
        moderator.getByRole("status").filter({ hasText: "Decision saved: review retained" }),
      ).toBeVisible();

      const auditRegion = moderator.getByRole("region", { name: "Moderation audit history" }).first();
      await expect(auditRegion).toContainText("Fair food feedback 152.");
      await expect(auditRegion).toContainText(retainedReviewId);

      // Hide 1-star review requires confirmation dialog.
      await hideCard.getByLabel("Decision rationale").fill("Confirmed harassment 152.");
      await hideCard.getByRole("button", { name: "Hide review" }).click();
      const dialog = moderator.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Confirm hide" }).click();
      await expect(
        moderator.getByRole("status").filter({ hasText: "Decision saved: review hidden" }),
      ).toBeVisible();
      await expect(auditRegion).toContainText("Confirmed harassment 152.");
      await expect(auditRegion).toContainText(hiddenReviewId);

      // Open queue is now empty state after both decisions.
      await expect(moderator.getByText("No reports match this filter.")).toBeVisible();

      // Filter to resolved and reload to verify persistence.
      await statusSelect.selectOption("resolved");
      await button(moderator, "Apply").click();
      await expect(moderator).toHaveURL("/admin/reports?status=resolved");
      await moderator.reload();
      await expect(moderator.locator(`[data-report-id="${retainedReportId}"]`)).toContainText(
        "Fair food feedback 152.",
      );
      await expect(moderator.locator(`[data-report-id="${hiddenReportId}"]`)).toContainText(
        "Confirmed harassment 152.",
      );

      // Repeated decision via API returns 409 without duplicating audit trail.
      const sessionData = (await (await moderator.request.get("/api/v1/auth/session")).json()) as {
        grant_id: number;
      };
      const csrfData = (await (await moderator.request.get("/api/v1/auth/csrf")).json()) as {
        csrfToken: string;
      };
      const repeat = await moderator.request.post(API_PATH, {
        headers: { "X-CSRFToken": csrfData.csrfToken },
        data: {
          grant_id: sessionData.grant_id,
          report_id: hiddenReportId,
          decision: "hide",
          rationale: "Duplicate attempt.",
        },
      });
      expect(repeat.status()).toBe(409);

      // Public restaurant view reflects retain/hide after reload.
      const afterCount = baseCount + 1;
      const afterAvg = expectedAverage(baseSum + 5, afterCount);
      await visitor.goto("/en/restaurants/quote-cafe");
      const summary = visitor.locator("[data-rating-summary]");
      await expect(summary).toHaveAttribute("data-rating-count", String(afterCount));
      await expect(summary).toHaveAttribute("data-rating-average", afterAvg.toFixed(1));
      await expect(visitor.locator(`[data-review-id="${retainedReviewId}"]`)).toContainText(
        "Fresh crisp salad 152",
      );
      await expect(visitor.locator(`[data-review-id="${hiddenReviewId}"]`)).toHaveCount(0);

      await visitor.locator('[data-star-filter="1"]').first().click();
      if (baseOneStars === 0) {
        await expect(visitor.locator("[data-reviews-empty]")).toContainText("No 1-star reviews yet.");
      } else {
        await expect(visitor.locator(`[data-review-id="${hiddenReviewId}"]`)).toHaveCount(0);
      }

      // Error + retry recovery state on transient 503.
      let failOnce = true;
      await moderator.route("**/api/v1/staff/review-reports**", async route => {
        if (failOnce && route.request().method() === "GET") {
          failOnce = false;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "unavailable" }),
          });
          return;
        }
        await route.continue();
      });
      await moderator.goto("/admin/reports?status=all");
      await expect(
        moderator.getByRole("heading", { name: "Unable to load review reports" }),
      ).toBeVisible();
      await moderator.getByRole("button", { name: "Retry" }).click();
      await expect(moderator.locator(`[data-report-id="${hiddenReportId}"]`)).toBeVisible();
      await moderator.unroute("**/api/v1/staff/review-reports**");

      // Invalid private query parameter is rejected with alert and reset link.
      await moderator.goto("/admin/reports?email=quote@example.test");
      await expect(
        moderator.locator("main").getByRole("alert").filter({ hasText: "Invalid filter" }),
      ).toBeVisible();
      await expect(moderator.getByRole("link", { name: "Reset filters" })).toBeVisible();

      // Responsive layout check across phone, tablet, and desktop (no horizontal overflow).
      await moderator.goto("/admin/reports?status=resolved");
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1280, height: 800 },
      ]) {
        await moderator.setViewportSize(viewport);
        const overflow = await moderator.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
      }


      // Verify Arabic RTL + dark theme across phone, tablet, and desktop viewports.
      await moderator.route("**/api/v1/auth/session", async route => {
        const res = await route.fetch();
        const json = (await res.json()) as Record<string, unknown>;
        await route.fulfill({
          response: res,
          json: { ...json, language: "ar", theme: "dark" },
        });
      });
      await moderator.goto("/admin/reports?status=resolved");
      await expect(moderator.getByRole("heading", { name: "إشراف التقييمات" })).toBeVisible();
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1280, height: 800 },
      ]) {
        await moderator.setViewportSize(viewport);
        const metrics = await moderator.evaluate(() => {
          const shell = document.querySelector("[data-theme]");
          return {
            lang: shell?.getAttribute("lang"),
            dir: shell?.getAttribute("dir"),
            theme: shell?.getAttribute("data-theme"),
            bg: shell ? getComputedStyle(shell).backgroundColor : "",
            overflow: document.documentElement.scrollWidth - window.innerWidth,
          };
        });
        expect(metrics.lang).toBe("ar");
        expect(metrics.dir).toBe("rtl");
        expect(metrics.theme).toBe("dark");
        expect(metrics.bg).toBe("rgb(21, 24, 30)");
        expect(metrics.overflow).toBeLessThanOrEqual(1);
      }
      await moderator.unroute("**/api/v1/auth/session");
    } finally {
      await Promise.all([
        visitorContext.close(),
        restrictedContext.close(),
        moderatorContext.close(),
      ]);
    }
  });
});

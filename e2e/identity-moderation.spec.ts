import { expect, test, type Browser, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

const CONSOLE_PATH = "/api/v1/staff/console/review-reports";
const REPORT_API = "account/review-reports";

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

async function enterPlatformWithMfa(page: Page, email: string) {
  await signIn(page, email);
  expect((await page.request.get(CONSOLE_PATH)).status()).toBe(403);
  await button(page, "Platform").click();
  await button(page, "Set up authenticator").click();
  const key = await page.locator("code").innerText();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
  await expect(page.getByRole("link", { name: "Staff console" })).toBeVisible();
}

test.describe("review reporting and moderation", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("visitors report reviews privately and MFA moderators retain or hide reviews with audit history", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const visitorContext = await browser.newContext();
    const financeContext = await browser.newContext();
    const moderatorContext = await browser.newContext();

    try {
      const visitor = await visitorContext.newPage();
      const finance = await financeContext.newPage();
      const moderator = await moderatorContext.newPage();

      // Anonymous visitor cannot access moderation console.
      expect((await visitor.request.get(CONSOLE_PATH)).status()).toBe(401);

      const baseline = await fetchPublicReviews(visitor);
      const baseCount = baseline.summary.count;
      const baseSum = sumRatings(baseline.summary.distribution);
      const baseOneStars = baseline.summary.distribution["1"];

      // Seed two published reviews on quote-cafe from separate customers.
      const retainedReviewId = await createPublishedReview(
        browser,
        "quote@example.test",
        5,
        "Fresh crisp salad",
      );
      const hiddenReviewId = await createPublishedReview(
        browser,
        "first@example.test",
        1,
        "Rude spam message",
      );

      const withBothCount = baseCount + 2;
      const withBothAvg = expectedAverage(baseSum + 6, withBothCount);

      // Finance platform staff with MFA still cannot access review moderation.
      await enterPlatformWithMfa(finance, "review-finance@example.test");
      expect((await finance.request.get(CONSOLE_PATH)).status()).toBe(403);

      // Separate visitor session views reviews and flags both privately.
      await visitor.goto("/en/restaurants/quote-cafe");
      const summary = visitor.locator("[data-rating-summary]");
      await expect(summary).toHaveAttribute("data-rating-count", String(withBothCount));
      await expect(summary).toHaveAttribute("data-rating-average", withBothAvg.toFixed(1));

      const retainedCard = visitor.locator(`[data-review-id="${retainedReviewId}"]`);
      await expect(retainedCard).toContainText("Fresh crisp salad");
      await retainedCard.getByRole("button", { name: "Report review" }).click();
      // Validation guard when submitting without a reason.
      await retainedCard.getByRole("button", { name: "Submit report" }).click();
      await expect(retainedCard.getByRole("alert")).toContainText("Select a reason for your report.");
      await retainedCard.getByLabel("Reason").selectOption("off_topic");
      await retainedCard.getByLabel("Details (optional)").fill("PRIVATE_RETAIN_DETAIL_110");
      await retainedCard.getByRole("button", { name: "Submit report" }).click();
      await expect(retainedCard.getByRole("status")).toContainText(
        "Report submitted for private review.",
      );

      const hiddenCard = visitor.locator(`[data-review-id="${hiddenReviewId}"]`);
      await expect(hiddenCard).toContainText("Rude spam message");
      await hiddenCard.getByRole("button", { name: "Report review" }).click();
      await hiddenCard.getByLabel("Reason").selectOption("harassment");
      await hiddenCard.getByLabel("Details (optional)").fill("PRIVATE_HIDE_DETAIL_110");
      await hiddenCard.getByRole("button", { name: "Submit report" }).click();
      await expect(hiddenCard.getByRole("status")).toContainText(
        "Report submitted for private review.",
      );

      // Public APIs disclose no reporter identity, reasons, or private notes.
      const publicBeforeMod = await visitor.request.get(
        "/api/v1/account/public-reviews?slug=quote-cafe",
      );
      const ratingsBeforeMod = await visitor.request.get("/api/v1/account/public-ratings");
      const publicPayload = (await publicBeforeMod.text()) + (await ratingsBeforeMod.text());
      for (const secret of [
        "PRIVATE_RETAIN_DETAIL_110",
        "PRIVATE_HIDE_DETAIL_110",
        "quote@example.test",
        "first@example.test",
        "harassment",
        "off_topic",
      ]) {
        expect(publicPayload).not.toContain(secret);
      }

      // Separate moderator session signs in, completes MFA, and inspects reports.
      await enterPlatformWithMfa(moderator, "review-moderator@example.test");
      const consoleResponse = await moderator.goto(CONSOLE_PATH);
      expect(consoleResponse).not.toBeNull();
      expect(consoleResponse!.status()).toBe(200);
      const headers = consoleResponse!.headers();
      expect(headers["cache-control"]).toContain("no-store");
      expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");

      const retainPanel = moderator
        .locator("[data-report-id]")
        .filter({ hasText: retainedReviewId });
      await expect(retainPanel).toContainText("Fresh crisp salad");
      await expect(retainPanel).toContainText("PRIVATE_RETAIN_DETAIL_110");
      await expect(retainPanel).not.toContainText("quote@example.test");

      const hidePanel = moderator
        .locator("[data-report-id]")
        .filter({ hasText: hiddenReviewId });
      await expect(hidePanel).toContainText("Rude spam message");
      await expect(hidePanel).toContainText("PRIVATE_HIDE_DETAIL_110");
      await expect(hidePanel).not.toContainText("first@example.test");

      const hiddenReportId = await hidePanel.getAttribute("data-report-id");
      const grantId = await hidePanel.locator('input[name="grant_id"]').inputValue();
      expect(hiddenReportId).toBeTruthy();
      expect(grantId).toBeTruthy();

      // Retain the 5-star review with rationale and verify audit history.
      await retainPanel.getByLabel("Decision rationale").fill("Fair customer food feedback.");
      await retainPanel.getByRole("button", { name: "Retain review" }).click();
      await expect(moderator.getByRole("status").filter({ hasText: "Decision saved" })).toContainText("review retained");
      const auditTable = moderator.getByRole("region", { name: "Moderation audit history" });
      await expect(auditTable).toContainText("Retained");
      await expect(auditTable).toContainText("Fair customer food feedback.");
      await expect(auditTable).toContainText(retainedReviewId);

      // Hide the 1-star review with rationale and verify audit history.
      await hidePanel.getByLabel("Decision rationale").fill("Confirmed abusive language violation.");
      await hidePanel.getByRole("button", { name: "Hide review" }).click();
      await expect(moderator.getByRole("status").filter({ hasText: "Decision saved" })).toContainText("review hidden");
      await expect(auditTable).toContainText("Hidden");
      await expect(auditTable).toContainText("Confirmed abusive language violation.");
      await expect(auditTable).toContainText(hiddenReviewId);

      // Repeated decision on the already-resolved report returns 409 and cannot skew totals.
      const csrfRes = await moderator.request.get("/api/v1/auth/csrf");
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      const repeat = await moderator.request.post(CONSOLE_PATH, {
        headers: { "X-CSRFToken": csrfToken },
        form: {
          grant_id: grantId,
          report_id: hiddenReportId!,
          decision: "hide",
          rationale: "Repeated moderator submit.",
        },
      });
      expect(repeat.status()).toBe(409);

      // Visitor reloads: retained review stays visible, hidden review removed, counts/averages updated.
      const afterCount = baseCount + 1;
      const afterAvg = expectedAverage(baseSum + 5, afterCount);

      await visitor.reload();
      await expect(summary).toHaveAttribute("data-rating-count", String(afterCount));
      await expect(summary).toHaveAttribute("data-rating-average", afterAvg.toFixed(1));
      await expect(visitor.locator(`[data-review-id="${retainedReviewId}"]`)).toContainText(
        "Fresh crisp salad",
      );
      await expect(visitor.locator(`[data-review-id="${hiddenReviewId}"]`)).toHaveCount(0);

      // Rating filter reflects hidden decision.
      await visitor.locator('[data-star-filter="1"]').click();
      if (baseOneStars === 0) {
        await expect(visitor.locator("[data-reviews-empty]")).toContainText("No 1-star reviews yet.");
      } else {
        await expect(visitor.locator(`[data-review-id="${hiddenReviewId}"]`)).toHaveCount(0);
      }

      // Public ratings summary endpoint agrees.
      const ratingsAfter = await visitor.request.get("/api/v1/account/public-ratings");
      expect(ratingsAfter.status()).toBe(200);
      const { items } = (await ratingsAfter.json()) as {
        items: { slug: string; count: number; average: number | null }[];
      };
      const cafeSummary = items.find(item => item.slug === "quote-cafe");
      expect(cafeSummary).toMatchObject({ count: afterCount, average: afterAvg });

      // Hidden review cannot be newly reported.
      const lateReport = await csrfPost(visitor, REPORT_API, {
        review_id: hiddenReviewId,
        reason: "spam",
      });
      expect(lateReport.status()).toBe(404);
    } finally {
      await Promise.all([
        visitorContext.close(),
        financeContext.close(),
        moderatorContext.close(),
      ]);
    }
  });
});

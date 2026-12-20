import { openKitchen } from "./order-kitchen";
import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

async function currentGrantId(page: Page): Promise<number> {
  const res = await page.request.get("/api/v1/auth/session");
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { grant_id: number };
  return body.grant_id;
}

test.describe("owner review replies", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("enforces ownership boundaries, retries without duplication, and shows attributed reply to visitors", async ({
    page,
    browser,
  }) => {
    // Unauthenticated callers are rejected.
    expect((await page.request.get("/api/v1/workspace/reviews?grant_id=1")).status()).toBe(401);
    expect(
      (
        await csrfPost(page, "workspace/review-replies", {
          grant_id: 1,
          review_id: "00000000-0000-0000-0000-000000000000",
          text: "Unauthorized",
        })
      ).status(),
    ).toBe(401);

    // Customer places and receives an order, then submits a published review.
    const { reference, id: orderId } = await placeMerchantOrder(page);
    await deliverMerchantOrder(page, browser, reference, orderId);

    const customerText = "Hot soup and quick handoff";
    await page.goto(`/en/orders/${orderId}`);
    const rateSection = page.getByRole("region", { name: "Rate your order" });
    await rateSection.getByRole("radio", { name: "4 stars" }).check();
    await rateSection.getByLabel("Review (optional)").fill(customerText);
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();
    await expect(page.getByRole("region", { name: "Your review" })).toContainText(customerText);

    const reviewLookup = await page.request.get(`/api/v1/account/reviews?order_id=${orderId}`);
    expect(reviewLookup.status()).toBe(200);
    const { review } = (await reviewLookup.json()) as { review: { id: string } };
    const reviewId = review.id;

    // Customer account cannot access owner review listing or post a reply.
    const customerGrantId = await currentGrantId(page);
    expect(
      (await page.request.get(`/api/v1/workspace/reviews?grant_id=${customerGrantId}`)).status(),
    ).toBe(403);
    expect(
      (
        await csrfPost(page, "workspace/review-replies", {
          grant_id: customerGrantId,
          review_id: reviewId,
          text: "Customer attempt",
        })
      ).status(),
    ).toBe(403);

    // Unrelated owner, manager, and kitchen staff are rejected.
    const otherOwnerContext = await browser.newContext();
    const managerContext = await browser.newContext();
    const kitchenContext = await browser.newContext();
    try {
      const otherOwnerPage = await otherOwnerContext.newPage();
      await signIn(otherOwnerPage, "other-owner@example.test");
      await button(otherOwnerPage, "Restaurant · Other").click();
      const otherReviews = otherOwnerPage.getByRole("region", { name: "Customer reviews" });
      await expect(otherReviews).toBeVisible();
      await expect(otherReviews).not.toContainText(customerText);
      const otherGrantId = await currentGrantId(otherOwnerPage);
      expect(
        (
          await csrfPost(otherOwnerPage, "workspace/review-replies", {
            grant_id: otherGrantId,
            review_id: reviewId,
            text: "Cross-restaurant attempt",
          })
        ).status(),
      ).toBe(404);

      const managerPage = await managerContext.newPage();
      await signIn(managerPage, "quote-manager@example.test");
      await button(managerPage, "Restaurant · Quote Cafe").click();
      await expect(managerPage.getByRole("region", { name: "Merchant dispatch" })).toBeVisible();
      await expect(managerPage.getByRole("region", { name: "Customer reviews" })).toHaveCount(0);
      const managerGrantId = await currentGrantId(managerPage);
      expect(
        (await managerPage.request.get(`/api/v1/workspace/reviews?grant_id=${managerGrantId}`)).status(),
      ).toBe(403);
      expect(
        (
          await csrfPost(managerPage, "workspace/review-replies", {
            grant_id: managerGrantId,
            review_id: reviewId,
            text: "Manager attempt",
          })
        ).status(),
      ).toBe(403);

      const kitchenPage = await kitchenContext.newPage();
      await openKitchen(kitchenPage);
      const kitchenGrantId = await currentGrantId(kitchenPage);
      expect(
        (await kitchenPage.request.get(`/api/v1/workspace/reviews?grant_id=${kitchenGrantId}`)).status(),
      ).toBe(403);
      expect(
        (
          await csrfPost(kitchenPage, "workspace/review-replies", {
            grant_id: kitchenGrantId,
            review_id: reviewId,
            text: "Kitchen attempt",
          })
        ).status(),
      ).toBe(403);
    } finally {
      await Promise.all([
        otherOwnerContext.close(),
        managerContext.close(),
        kitchenContext.close(),
      ]);
    }

    // Authorized owner replies to the published review in a dedicated session.
    const replyText = "Thank you for dining with Quote Cafe!";
    const ownerContext = await browser.newContext();
    try {
      const ownerPage = await ownerContext.newPage();
      await signIn(ownerPage, "review-owner@example.test");
      await button(ownerPage, "Restaurant · Quote Cafe").click();

      const ownerSection = ownerPage.getByRole("region", { name: "Customer reviews" });
      await expect(ownerSection).toBeVisible();
      const ownerGrantId = await currentGrantId(ownerPage);
      const reviewCard = ownerSection.locator(`[data-owner-review-id="${reviewId}"]`);
      await expect(reviewCard).toBeVisible();
      await expect(reviewCard).toContainText("4 out of 5 stars");
      await expect(reviewCard).toContainText(customerText);

      // Client-side empty submission guard.
      await reviewCard.getByRole("button", { name: "Post reply" }).click();
      await expect(reviewCard.getByRole("alert")).toContainText("Enter a reply before posting.");

      await reviewCard.getByLabel("Your reply").fill(replyText);
      await reviewCard.getByRole("button", { name: "Post reply" }).click();
      await expect(reviewCard.getByRole("status")).toContainText("Reply published.");
      await expect(reviewCard).toContainText("Reply from Quote Cafe");
      await expect(reviewCard).toContainText(replyText);
      await expect(reviewCard).toContainText("4 out of 5 stars");
      await expect(reviewCard).toContainText(customerText);
      await expect(reviewCard.getByRole("button", { name: "Post reply" })).toHaveCount(0);

      // Reload confirms persistence.
      await ownerPage.reload();
      const reloadedCard = ownerPage
        .getByRole("region", { name: "Customer reviews" })
        .locator(`[data-owner-review-id="${reviewId}"]`);
      await expect(reloadedCard).toContainText("Reply from Quote Cafe");
      await expect(reloadedCard).toContainText(replyText);
      await expect(reloadedCard).toContainText(customerText);

      // Retry with identical text succeeds without duplication.
      const beforeRetry = await ownerPage.request.get(
        `/api/v1/workspace/reviews?grant_id=${ownerGrantId}`,
      );
      expect(beforeRetry.status()).toBe(200);
      const originalReply = (
        (await beforeRetry.json()) as {
          reviews: { id: string; reply: { id: string; text: string } }[];
        }
      ).reviews.find(item => item.id === reviewId)?.reply;
      expect(originalReply?.text).toBe(replyText);

      const retryResp = await csrfPost(ownerPage, "workspace/review-replies", {
        grant_id: ownerGrantId,
        review_id: reviewId,
        text: `  ${replyText}  `,
      });
      expect(retryResp.status()).toBe(200);
      expect(((await retryResp.json()) as { reply: { id: string } }).reply.id).toBe(
        originalReply?.id,
      );

      // Conflicting overwrite attempt is rejected and preserves the original reply.
      const conflictResp = await csrfPost(ownerPage, "workspace/review-replies", {
        grant_id: ownerGrantId,
        review_id: reviewId,
        text: "Attempted replacement text",
      });
      expect(conflictResp.status()).toBe(409);
      expect(((await conflictResp.json()) as { error: string }).error).toBe("reply_exists");

      const afterRetry = await ownerPage.request.get(
        `/api/v1/workspace/reviews?grant_id=${ownerGrantId}`,
      );
      const matching = (
        (await afterRetry.json()) as { reviews: { id: string; reply: { id: string; text: string } }[] }
      ).reviews.filter(item => item.id === reviewId);
      expect(matching).toHaveLength(1);
      expect(matching[0].reply.text).toBe(replyText);
    } finally {
      await ownerContext.close();
    }

    // Separate anonymous visitor session reads the reply alongside the unchanged customer review.
    const visitorContext = await browser.newContext();
    try {
      const visitor = await visitorContext.newPage();
      await visitor.goto("/en/restaurants/quote-cafe");
      const publicSection = visitor.getByRole("region", { name: "Customer reviews" });
      const publicCard = publicSection.locator(`[data-review-id="${reviewId}"]`);
      await expect(publicCard).toBeVisible();
      await expect(publicCard).toHaveAttribute("data-review-rating", "4");
      await expect(publicCard).toContainText("4 out of 5 stars");
      await expect(publicCard).toContainText(customerText);
      await expect(publicCard).toContainText(/Quote Cafe/i);
      await expect(publicCard).toContainText(replyText);

      // Reload confirms public persistence.
      await visitor.reload();
      const reloadedPublicCard = visitor
        .getByRole("region", { name: "Customer reviews" })
        .locator(`[data-review-id="${reviewId}"]`);
      await expect(reloadedPublicCard).toContainText(customerText);
      await expect(reloadedPublicCard).toContainText(replyText);
      await expect(reloadedPublicCard).toContainText(/Quote Cafe/i);

      // Arabic page displays the same review and reply without altering text.
      await visitor.goto("/restaurants/quote-cafe");
      const arabicCard = visitor
        .getByRole("region", { name: "تقييمات العملاء" })
        .locator(`[data-review-id="${reviewId}"]`);
      await expect(arabicCard).toContainText(customerText);
      await expect(arabicCard).toContainText(replyText);

      // Public API exposes the reply without leaking private owner or customer emails.
      const publicApi = await visitor.request.get(
        "/api/v1/account/public-reviews?slug=quote-cafe",
      );
      expect(publicApi.status()).toBe(200);
      const raw = await publicApi.text();
      expect(raw).toContain(customerText);
      expect(raw).toContain(replyText);
      expect(raw).not.toContain("review-owner@example.test");
      expect(raw).not.toContain("quote@example.test");
    } finally {
      await visitorContext.close();
    }
  });
});

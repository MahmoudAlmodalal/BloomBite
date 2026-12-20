import { expect, test } from "@playwright/test";
import { signIn } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

test.describe("customer order reviews", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("enforces eligibility, rating validation, single submission, persistence, and ownership", async ({
    page,
    browser,
  }) => {
    const anonGet = await page.request.get(
      "/api/v1/account/reviews?order_id=00000000-0000-0000-0000-000000000000",
    );
    expect(anonGet.status()).toBe(401);
    const anonPost = await csrfPost(page, "account/reviews", {
      order_id: "00000000-0000-0000-0000-000000000000",
      rating: 5,
    });
    expect(anonPost.status()).toBe(401);

    const { reference, id } = await placeMerchantOrder(page);

    const preDeliveryLookup = await page.request.get(`/api/v1/account/reviews?order_id=${id}`);
    expect(preDeliveryLookup.status()).toBe(200);
    expect(await preDeliveryLookup.json()).toMatchObject({ eligible: false, review: null });
    const preDeliveryPost = await csrfPost(page, "account/reviews", { order_id: id, rating: 5 });
    expect(preDeliveryPost.status()).toBe(409);
    expect((await preDeliveryPost.json()).error).toBe("order_not_delivered");

    await page.goto(`/en/orders/${id}`);
    await expect(page.getByRole("region", { name: "Rate your order" })).toHaveCount(0);

    await deliverMerchantOrder(page, browser, reference, id);

    // Return via order history Past filter.
    await page.goto("/en/orders");
    await page.getByRole("group", { name: "Order filters" }).getByRole("button", { name: "Past", exact: true }).click();
    await page.getByRole("link").filter({ has: page.getByText(reference, { exact: true }) }).click();
    await expect(page).toHaveURL(new RegExp(`/en/orders/${id}$`));

    const rateSection = page.getByRole("region", { name: "Rate your order" });
    await expect(rateSection).toBeVisible();
    await expect(rateSection).toContainText("Quote Cafe");

    // Client-side missing-rating guard.
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();
    await expect(rateSection.getByRole("alert")).toContainText("Select a rating from 1 to 5 stars.");

    // API rejects invalid ratings.
    for (const badRating of [0, 6, 3.5, "5"]) {
      const bad = await csrfPost(page, "account/reviews", { order_id: id, rating: badRating });
      expect(bad.status()).toBe(400);
      expect((await bad.json()).error).toBe("invalid_rating");
    }

    await rateSection.getByRole("radio", { name: "4 stars" }).check();
    await rateSection.getByLabel("Review (optional)").fill("Hot soup and quick handoff");
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();

    const submitted = page.getByRole("region", { name: "Your review" });
    await expect(submitted).toBeVisible();
    await expect(submitted).toContainText("4 out of 5 stars");
    await expect(submitted).toContainText("Hot soup and quick handoff");
    await expect(rateSection).toHaveCount(0);

    // Reload and revisit from order history to confirm persistence.
    await page.reload();
    await expect(submitted).toContainText("4 out of 5 stars");
    await expect(submitted).toContainText("Hot soup and quick handoff");

    await page.goto("/en/orders");
    await page.getByRole("link").filter({ has: page.getByText(reference, { exact: true }) }).click();
    await expect(page.getByRole("region", { name: "Your review" })).toContainText(
      "Hot soup and quick handoff",
    );

    // Arabic view shows the persisted review.
    await page.goto(`/orders/${id}`);
    const arabicSubmitted = page.getByRole("region", { name: "تقييمك" });
    await expect(arabicSubmitted).toContainText("4 من 5 نجوم");
    await expect(arabicSubmitted).toContainText("Hot soup and quick handoff");

    // Duplicate submission is rejected and preserves the original review.
    const dup = await csrfPost(page, "account/reviews", {
      order_id: id,
      rating: 1,
      text: "Overwrite attempt",
    });
    expect(dup.status()).toBe(409);
    const dupBody = await dup.json();
    expect(dupBody.error).toBe("review_exists");
    expect(dupBody.review.rating).toBe(4);
    expect(dupBody.review.text).toBe("Hot soup and quick handoff");

    // Foreign customer cannot read or submit a review for this order.
    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await signIn(otherPage, "second@example.test");
      expect((await otherPage.request.get(`/api/v1/account/reviews?order_id=${id}`)).status()).toBe(
        404,
      );
      expect(
        (await csrfPost(otherPage, "account/reviews", { order_id: id, rating: 2 })).status(),
      ).toBe(404);
      await otherPage.goto(`/en/orders/${id}`);
      await expect(otherPage.getByRole("heading", { name: "Order not found" })).toBeVisible();
    } finally {
      await otherContext.close();
    }
  });

  test("supports text-free review submission and displays it on return", async ({
    page,
    browser,
  }) => {
    const { reference, id } = await placeMerchantOrder(page);
    await deliverMerchantOrder(page, browser, reference, id);

    await page.goto(`/en/orders/${id}`);
    const rateSection = page.getByRole("region", { name: "Rate your order" });
    await rateSection.getByRole("radio", { name: "5 stars" }).check();
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();

    const submitted = page.getByRole("region", { name: "Your review" });
    await expect(submitted).toContainText("5 out of 5 stars");
    await expect(submitted).toContainText("No written comment");

    await page.reload();
    await expect(submitted).toContainText("5 out of 5 stars");
    await expect(submitted).toContainText("No written comment");
  });
});

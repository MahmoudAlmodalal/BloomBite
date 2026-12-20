import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

async function csrfMultipart(
  page: Page,
  path: string,
  multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>,
) {
  const csrfRes = await page.request.get("/api/v1/auth/csrf");
  expect(csrfRes.ok()).toBe(true);
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  return page.request.post(`/api/v1/${path}`, {
    headers: { "X-CSRFToken": csrfToken },
    multipart,
  });
}

async function signInModerator(moderator: Page) {
  await signIn(moderator, "photo-moderator@example.test");
  await button(moderator, "Platform").click();
  await button(moderator, "Set up authenticator").click();
  const key = await moderator.locator("code").innerText();
  await moderator.getByLabel("Authenticator code").fill(authenticator(key));
  await button(moderator, "Verify and enter").click();
  await expect(moderator.getByRole("link", { name: "Staff console" })).toBeVisible();
  const sessionRes = await moderator.request.get("/api/v1/auth/session");
  expect(sessionRes.ok()).toBe(true);
  const session = (await sessionRes.json()) as { grant_id: number };
  expect(session.grant_id).toBeTruthy();
  return session.grant_id;
}

test.describe("customer review photos", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("validates uploads, protects pending and rejected media, supports retries, and moderates with audit", async ({
    page,
    browser,
  }) => {
    const validPng = readFileSync("public/bloombite/home/category-chicken.png");
    const validJpg = readFileSync("public/bloombite/home/kitchen-grandma.jpg");

    const anonPhotoUrl = "/api/v1/account/review-photo?review=00000000-0000-0000-0000-000000000000";
    expect((await page.request.get("/api/v1/account/reviews/photo?review=00000000-0000-0000-0000-000000000000")).status()).toBe(401);
    expect((await page.request.get(anonPhotoUrl)).status()).toBe(404);

    const { reference, id } = await placeMerchantOrder(page);
    await deliverMerchantOrder(page, browser, reference, id);

    // Submit review with an invalid photo attached on the initial form:
    // the review must still save, and the error must clearly tell the user what failed.
    await page.goto(`/en/orders/${id}`);
    const rateSection = page.getByRole("region", { name: "Rate your order" });
    await rateSection.getByRole("radio", { name: "5 stars" }).check();
    await rateSection.getByLabel("Review (optional)").fill("Crispy and warm");
    await rateSection.getByLabel("Photo (optional)").setInputFiles({
      name: "bad.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not an image"),
    });
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();

    const submitted = page.getByRole("region", { name: "Your review" });
    await expect(submitted).toBeVisible();
    await expect(submitted).toContainText("5 out of 5 stars");
    await expect(submitted).toContainText("Crispy and warm");
    await expect(submitted.getByRole("alert")).toContainText(/JPEG, PNG, or WebP/i);
    await expect(submitted).toContainText("No photo attached.");

    const reviewLookup = await (await page.request.get(`/api/v1/account/reviews?order_id=${id}`)).json();
    const reviewId = reviewLookup.review.id as string;
    expect((await page.request.get(`/api/v1/account/review-photo?review=${reviewId}`)).status()).toBe(404);

    // Retrying with an oversized (> 5 MB) file rejects without touching the review.
    await submitted.getByLabel("Add photo (optional)").setInputFiles({
      name: "huge.png",
      mimeType: "image/png",
      buffer: Buffer.concat([validPng, Buffer.alloc(5 * 1024 * 1024)]),
    });
    await submitted.getByRole("button", { name: "Upload photo", exact: true }).click();
    await expect(submitted.getByRole("alert")).toContainText(/5 MB/i);
    await expect(submitted).toContainText("No photo attached.");

    // Foreign customer and restaurant owner cannot attach or moderate photos.
    const foreignContext = await browser.newContext();
    const ownerContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const modContext = await browser.newContext();
    try {
      const foreign = await foreignContext.newPage();
      await signIn(foreign, "second@example.test");
      expect((await foreign.request.get(`/api/v1/account/reviews/photo?review=${reviewId}`)).status()).toBe(404);
      const foreignUpload = await csrfMultipart(foreign, "account/reviews/photo", {
        review_id: reviewId,
        photo: { name: "chicken.png", mimeType: "image/png", buffer: validPng },
      });
      expect(foreignUpload.status()).toBe(404);
      expect((await foreign.request.get("/api/v1/staff/review-photos?grant_id=1")).status()).toBe(403);

      const owner = await ownerContext.newPage();
      await signIn(owner, "review-owner@example.test");
      const ownerSession = (await (await owner.request.get("/api/v1/auth/session")).json()) as {
        grants: { id: number; role: string }[];
      };
      const ownerGrant = ownerSession.grants.find(g => g.role === "restaurant")!;
      expect((await owner.request.get(`/api/v1/account/reviews/photo?review=${reviewId}`)).status()).toBe(403);
      expect((await owner.request.get(`/api/v1/staff/review-photos?grant_id=${ownerGrant.id}`)).status()).toBe(403);

      // Customer retries with a valid PNG; stays pending and hidden publicly without a second review.
      await submitted.getByLabel("Add photo (optional)").setInputFiles({
        name: "chicken.png",
        mimeType: "image/png",
        buffer: validPng,
      });
      await submitted.getByRole("button", { name: "Upload photo", exact: true }).click();
      await expect(submitted).toContainText("Photo pending review — not visible publicly yet.");
      await expect(submitted.getByRole("img", { name: "Approved review photo" })).toHaveCount(0);

      const afterAttachLookup = await (await page.request.get(`/api/v1/account/reviews?order_id=${id}`)).json();
      expect(afterAttachLookup.review.id).toBe(reviewId);

      const guest = await guestContext.newPage();
      expect((await guest.request.get(`/api/v1/account/review-photo?review=${reviewId}`)).status()).toBe(404);

      // Support moderator previews pending photo without customer PII and approves it.
      const moderator = await modContext.newPage();
      const modGrantId = await signInModerator(moderator);
      const queueRes = await moderator.request.get(`/api/v1/staff/review-photos?grant_id=${modGrantId}`);
      expect(queueRes.status()).toBe(200);
      expect(queueRes.headers()["cache-control"]).toContain("no-store");
      const queueText = await queueRes.text();
      expect(queueText).not.toContain("quote@example.test");
      const queue = JSON.parse(queueText) as {
        photos: { review_id: string; revision: number; preview_url: string; status: string }[];
      };
      const entry = queue.photos.find(item => item.review_id === reviewId);
      expect(entry).toBeTruthy();
      expect(entry!.status).toBe("pending");

      const previewRes = await moderator.request.get(entry!.preview_url);
      expect(previewRes.status()).toBe(200);
      expect(previewRes.headers()["content-type"]).toBe("image/jpeg");
      expect(previewRes.headers()["x-content-type-options"]).toBe("nosniff");
      expect(previewRes.headers()["cache-control"]).toContain("no-store");

      const approveRes = await csrfPost(moderator, "staff/review-photos/moderate", {
        grant_id: modGrantId,
        review_id: reviewId,
        action: "approve",
        revision: entry!.revision,
        reason: "Clear dish photo",
      });
      expect(approveRes.status()).toBe(200);
      const approved = (await approveRes.json()).photo as { revision: number; publicly_visible: boolean };
      expect(approved.publicly_visible).toBe(true);

      // Guest can now fetch approved photo on the published review.
      const publicRes = await guest.request.get(`/api/v1/account/review-photo?review=${reviewId}`);
      expect(publicRes.status()).toBe(200);
      expect(publicRes.headers()["content-type"]).toBe("image/jpeg");
      expect(publicRes.headers()["x-content-type-options"]).toBe("nosniff");
      expect(publicRes.headers()["cache-control"]).toContain("no-store");

      // Customer sees approved availability and rendered image in English and Arabic.
      await submitted.getByRole("button", { name: "Refresh photo status", exact: true }).click();
      await expect(submitted).toContainText("Photo approved — available for public display.");
      const approvedImg = submitted.getByRole("img", { name: "Approved review photo" });
      await expect.poll(() => approvedImg.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);

      await page.goto(`/orders/${id}`);
      const arSubmitted = page.getByRole("region", { name: "تقييمك" });
      await expect(arSubmitted).toContainText("تمت الموافقة على الصورة — متاحة للعرض العام.");

      // Moderator rejects (takes down) the photo; public URL immediately returns 404.
      const rejectRes = await csrfPost(moderator, "staff/review-photos/moderate", {
        grant_id: modGrantId,
        review_id: reviewId,
        action: "reject",
        revision: approved.revision,
        reason: "Blurry photo",
      });
      expect(rejectRes.status()).toBe(200);
      expect((await guest.request.get(`/api/v1/account/review-photo?review=${reviewId}`)).status()).toBe(404);

      await page.goto(`/en/orders/${id}`);
      await expect(submitted).toContainText("Photo not approved — not displayed publicly.");
      await expect(submitted).toContainText("Blurry photo");
      await expect(submitted.getByRole("img", { name: "Approved review photo" })).toHaveCount(0);

      // Replacing the rejected photo submits a fresh pending image without creating a second review.
      await submitted.getByLabel("Replace photo").setInputFiles({
        name: "replacement.jpg",
        mimeType: "image/jpeg",
        buffer: validJpg,
      });
      await submitted.getByRole("button", { name: "Upload photo", exact: true }).click();
      await expect(submitted).toContainText("Photo pending review — not visible publicly yet.");
      expect((await guest.request.get(`/api/v1/account/review-photo?review=${reviewId}`)).status()).toBe(404);
      const finalLookup = await (await page.request.get(`/api/v1/account/reviews?order_id=${id}`)).json();
      expect(finalLookup.review.id).toBe(reviewId);
    } finally {
      await Promise.all([
        foreignContext.close(),
        ownerContext.close(),
        guestContext.close(),
        modContext.close(),
      ]);
    }
  });

  test("allows submitting a verified review without any photo attached", async ({
    page,
    browser,
  }) => {
    const { reference, id } = await placeMerchantOrder(page);
    await deliverMerchantOrder(page, browser, reference, id);

    await page.goto(`/en/orders/${id}`);
    const rateSection = page.getByRole("region", { name: "Rate your order" });
    await rateSection.getByRole("radio", { name: "4 stars" }).check();
    await rateSection.getByRole("button", { name: "Submit review", exact: true }).click();

    const submitted = page.getByRole("region", { name: "Your review" });
    await expect(submitted).toContainText("4 out of 5 stars");
    await expect(submitted).toContainText("No photo attached.");
    await expect(submitted.getByRole("img", { name: "Approved review photo" })).toHaveCount(0);

    const lookup = await (await page.request.get(`/api/v1/account/reviews?order_id=${id}`)).json();
    const reviewId = lookup.review.id as string;
    expect((await page.request.get(`/api/v1/account/review-photo?review=${reviewId}`)).status()).toBe(404);
  });
});

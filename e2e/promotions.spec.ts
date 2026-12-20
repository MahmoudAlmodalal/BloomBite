import { expect, test } from "@playwright/test";

const offer = {
  code: "Spring-10", title: "Spring lunch", benefit: "10 ILS off", targets: "Olive Cafe",
  minimum_spend: "35.00", currency: "ILS", usage: "One per account", terms: "Lunch only",
  expires_at: "2099-01-01T00:00:00Z",
};

for (const locale of ["en", "ar"]) {
  test(`copy and withdraw a coupon in ${locale}`, async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const en = locale === "en";
    let live = true;
    await page.route(`**/api/promotions/coupons?locale=${locale}`, route =>
      route.fulfill({ json: { coupons: live ? [offer] : [] } }));
    await page.goto(en ? "/en/cart/coupons" : "/cart/coupons");
    const copy = page.getByRole("button", { name: en ? "Copy Spring-10" : "نسخ Spring-10" });
    await copy.click();
    await expect(page.getByText(en ? "Copied Spring-10" : "تم نسخ Spring-10")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(offer.code);
    live = false;
    await copy.click();
    await expect(copy).toHaveCount(0);
    await expect(page.getByText(en ? "No offers available right now" : "لا توجد عروض متاحة حاليًا")).toBeVisible();
  });
}

test("a withdrawn banner cannot open a hidden dish", async ({ page }) => {
  const banner = {
    id: 1, title: "Spring lunch", image_url: "https://cdn.example.test/lunch.png",
    restaurant_slug: "olive-cafe", restaurant_id: "11111111-1111-4111-8111-111111111111",
    item_id: "22222222-2222-4222-8222-222222222222",
  };
  await page.route("**/api/promotions/banners?locale=en", route => route.fulfill({ json: { banners: [banner] } }));
  await page.route("**/api/promotions/banners/1?locale=en", route => route.fulfill({ status: 404 }));
  await page.goto("/en");
  await page.getByRole("button", { name: banner.title }).click();
  await expect(page.getByText("This offer is no longer available.")).toBeVisible();
  await expect(page).toHaveURL(/\/en$/);
});

import { expect, menu, test } from "./catalog";

test("the selected dish shows its published photo, replacement and fallback", async ({ page, catalog }) => {
  const restaurant = menu();
  const [dish] = restaurant.sections[0].items;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const path = "/photos/8e2f3b6f-cee0-4248-8a89-6574dc8da81c";
  const replacement = "/photos/c3263290-824c-41de-be39-44baf4002973";
  dish.image_url = "https://localhost/api/v1" + path;
  catalog.reply("/restaurants/samboro", restaurant);
  catalog.reply(path, png);
  await page.goto("/en/restaurants/samboro");
  // Prerendered markup may remain hidden briefly while a reload streams in.
  const image = page.locator("article img:visible");
  await expect(image).toHaveCount(1);
  const publishedUrl = (source: string) =>
    new URL(source.replace("/photos/", "/catalog-photos/"), page.url()).href;
  await expect(image).toHaveJSProperty("src", publishedUrl(path));
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  expect(catalog.calls(path)).toBe(1);
  dish.image_url = "https://localhost/api/v1" + replacement;
  catalog.reply(replacement, png);
  await page.reload();
  await expect(image).toHaveCount(1);
  await expect(image).toHaveJSProperty("src", publishedUrl(replacement));
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  expect(catalog.calls(replacement)).toBe(1);
  catalog.reply(replacement, "<html>missing</html>");
  await page.reload();
  await expect(page.locator("article [data-placeholder]:visible")).toHaveCount(1);
  await expect(image).toHaveCount(0);
  const invalid = await page.request.get("/catalog-photos/not-a-photo");
  expect(invalid.status()).toBe(404);
  expect(catalog.calls("/photos/not-a-photo")).toBe(0);
});

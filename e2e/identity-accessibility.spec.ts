import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { csrfPost, ensureAddresses, fixture, QUOTE_EMAIL, receiptId, setCart } from "./order-helpers";

// The shared quote customer keeps preferences across browser contexts.
// Restore the fixture even when a keyboard assertion fails after switching to RTL.
test.afterEach(async ({ page }) => {
  const defaults = { language: "en", theme: "light" };
  const response = await csrfPost(page, "account/profile", defaults);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ email: QUOTE_EMAIL, ...defaults });
});

for (const [root, language, theme] of [
  ["/en", "en", "light"], ["/ar/dark", "ar", "dark"],
] as const) {
  test(`keyboard checkout and order announcements in ${language} ${theme}`, async ({ page }) => {
    const en = language === "en";
    await fixture(page, "quote-reset");
    await signIn(page, QUOTE_EMAIL);
    if (!en || theme !== "light") {
      await page.getByText(/^(Language and theme|اللغة والمظهر)$/).click();
      await page.locator('select[name="language"]').selectOption(language);
      await page.locator('select[name="theme"]').selectOption(theme);
      await page.getByRole("button", { name: /Save preferences|حفظ التفضيلات/ }).click();
      await expect(page).toHaveURL(new RegExp(`${root}/account$`));
    }
    await ensureAddresses(page);
    await setCart(page, 2);
    await page.goto(root + "/checkout");
    const main = page.getByRole("main");
    await expect(main).toHaveAttribute("dir", en ? "ltr" : "rtl");
    const review = button(page, en ? "Review quote" : "مراجعة عرض السعر");
    await expect(review).toBeEnabled();
    await review.focus();
    await page.keyboard.press("Enter");
    const cash = page.getByRole("radio", { name: en ? /Cash on delivery/ : /الدفع نقدًا/ });
    await expect(cash).toBeFocused();
    await expect(cash).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("textbox", { name: en ? /Order \/ kitchen notes/ : /ملاحظات للمطعم/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button(page, en ? "Place order" : "إرسال الطلب")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/order-confirmed\?order=/);
    const id = receiptId(page);
    await page.goto(root + "/orders/" + id);
    const status = page.getByRole("region", { name: en ? "Status" : "الحالة", exact: true });
    await expect(status).toHaveAttribute("aria-live", "polite");
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await expect(status).toContainText(en ? "Cash due on delivery" : "نقدًا عند الاستلام");
    await expect(main).not.toHaveAttribute("aria-live", "polite");
    await expect(main.getByText(/^BB-[A-F0-9]{8}$/)).toHaveAttribute("dir", "ltr");
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(status).toContainText(en ? "Showing last confirmed status" : "نعرض آخر حالة مؤكدة");
    const back = page.getByRole("link", { name: en ? "Orders" : "الطلبات", exact: true });
    await back.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(root + "/orders");
  });
}

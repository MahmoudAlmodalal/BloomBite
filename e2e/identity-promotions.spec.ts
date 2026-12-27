import { expect, test } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";

test("an owner submits an offer, operations reviews it, both can inspect usage", async ({
  page,
  browser,
}) => {
  test.setTimeout(100_000);
  await signIn(page, "review-owner@example.test");
  await button(page, "Restaurant · Quote Cafe").click();
  await expect(page.getByRole("region", { name: "Customer reviews" })).toBeVisible();
  const { grant_id } = await (await page.request.get("/api/v1/auth/session")).json();
  const legacy = "/api/v1/workspace/promotions/dashboard?grant_id=" + grant_id;
  const toggle = async (state: "on" | "off") => {
    const result = await page.request.post("http://127.0.0.1:3211/fixtures/promotions-" + state, {
      headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
    });
    expect(result.status()).toBe(204);
  };
  await toggle("on");
  try {
    await page.goto(legacy);
    await expect(page).toHaveURL("/workspace/promotions");
    const code = "SAVE" + Date.now();
    const fields = {
      code,
      title_en: "Welcome",
      title_ar: "ترحيب",
      terms_en: "Save ten",
      terms_ar: "خصم عشرة",
      active_from: new Date().toISOString(),
      active_until: new Date(Date.now() + 86_400_000).toISOString(),
      benefit_value: "10.00",
      budget: "500.00",
      platform_funding_percent: "40",
      restaurant_funding_percent: "60",
    };
    for (const [name, value] of Object.entries(fields)) {
      await page.locator('[name="' + name + '"]').fill(value);
    }
    await button(page, "Create draft").click();
    await button(page, "Submit for review").click();
    await expect(page.getByRole("heading", { name: /Submitted/ })).toBeVisible();
    const reviewer = await browser.newPage();
    await reviewer.goto("/en/sign-in?returnTo=%2Fadmin%2Fpromotions");
    await reviewer.getByLabel("Email", { exact: true }).fill("promo-agent@example.test");
    await reviewer.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
    await button(reviewer, "Sign in").click();
    await button(reviewer, "Set up authenticator").click();
    await reviewer
      .getByLabel("Authenticator code")
      .fill(authenticator(await reviewer.locator("code").innerText()));
    await button(reviewer, "Verify and enter").click();
    const submitted = reviewer.getByRole("link", { name: "Submitted", exact: true });
    await submitted.click();
    await expect(submitted).toHaveAttribute("aria-current", "page");
    await reviewer.getByRole("link", { name: code, exact: true }).click();
    await expect(reviewer.getByText(fields.terms_ar, { exact: true })).toBeVisible();
    await reviewer.getByLabel("Decision note (optional)").fill("Funding reviewed");
    await button(reviewer, "Approve").click();
    await expect(button(reviewer, "Pause")).toBeVisible();
    // The selected offer is still open but no longer belongs in the submitted queue.
    await expect(submitted).toHaveAttribute("aria-current", "page");
    await expect(reviewer.getByRole("link", { name: code, exact: true })).toHaveCount(0);
    await expect(reviewer.getByText("Funding reviewed", { exact: true }).first()).toBeVisible();
    await expect(reviewer.getByText("500.00 ILS", { exact: true })).toHaveAttribute("dir", "ltr");
    const selectedUrl = reviewer.url();
    await reviewer.getByRole("link", { name: "Usage and budgets", exact: true }).click();
    await expect(reviewer.getByRole("cell", { name: /500\.00/ }).first()).toBeVisible();
    expect(new URL(reviewer.url()).searchParams.get("campaign_id")).toBe(
      new URL(selectedUrl).searchParams.get("campaign_id"),
    );
    await reviewer.getByRole("main").getByRole("link", { name: "Promotions", exact: true }).click();
    await expect(reviewer).toHaveURL(selectedUrl);
    await expect(button(reviewer, "Pause")).toBeVisible();
    const staff = await (await reviewer.request.get("/api/v1/auth/session")).json();
    await reviewer.goto("/api/v1/staff/console/banners?grant_id=" + staff.grant_id);
    await expect(reviewer).toHaveURL("/admin/banners");
    await expect(reviewer.getByLabel("Campaign", { exact: false })).toContainText(code);
    await reviewer.close();
    await page.goto("/api/v1/workspace/promotions/monitor?grant_id=" + grant_id);
    await expect(page).toHaveURL("/workspace/promotions?view=usage");
    await expect(page.getByRole("cell", { name: /500\.00/ }).first()).toBeVisible();
  } finally {
    await toggle("off");
  }
  await page.goto(legacy);
  await expect(page).toHaveURL(legacy);
});

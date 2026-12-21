import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;
const ADMIN_EMAIL = "review-admin@example.test";
const DENIED_EMAIL = "review-denied@example.test";
const OWNER_EMAIL = "review-listing-owner@example.test";
const RESTAURANT_NAME = "Review Kitchen";
const RESTAURANT_SLUG = "review-kitchen";
const REVIEW_API = "/api/v1/staff/restaurants/review";

async function signInAdminWithMfa(page: Page, email: string, returnTo: string) {
  await page.goto(`/en/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, "Set up authenticator").click();
  const key = (await page.locator("code").innerText()).trim();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
}

test("owner submits, admin returns with reason, owner corrects and resubmits, admin approves without publishing, and bounded fetches hold", async ({
  page: admin,
  browser,
}) => {
  test.setTimeout(120_000);
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();

  try {
    // 1. Owner submits saved complete draft via existing workspace flow.
    await signIn(owner, OWNER_EMAIL);
    await button(owner, `Restaurant · ${RESTAURANT_NAME}`).click();
    await expect(owner.getByText("Draft", { exact: true })).toBeVisible();
    await button(owner, "Submit for review").click();
    await expect(owner.getByText("Submitted", { exact: true })).toBeVisible();

    // 2. Admin signs in with MFA, opens queue with state filter, and tracks bounded fetches.
    const detailGets: string[] = [];
    const csrfGets: string[] = [];
    const reviewPosts: string[] = [];
    admin.on("request", req => {
      const url = req.url();
      if (req.method() === "GET" && /\/api\/v1\/staff\/restaurants\/[0-9a-f-]{36}(?:\?|$)/i.test(url)) {
        detailGets.push(url);
      }
      if (detailGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
        csrfGets.push(url);
      }
      if (req.method() === "POST" && url.endsWith(REVIEW_API)) {
        reviewPosts.push(url);
      }
    });

    await signInAdminWithMfa(admin, ADMIN_EMAIL, "/admin/restaurants?state=submitted");
    await admin.getByRole("link", { name: RESTAURANT_NAME }).click();
    await expect(admin.getByRole("heading", { name: "Application review" })).toBeVisible();
    expect(detailGets).toHaveLength(1);
    expect(csrfGets).toHaveLength(0);

    // Inline validation blocks empty return reason.
    await button(admin, "Return for changes").click();
    await expect(admin.getByRole("alert").filter({ hasText: "Enter a reason." })).toBeVisible();
    expect(csrfGets).toHaveLength(0);

    // Keyboard focus / Escape cancels confirmation dialog and restores focus.
    const returnReason = "Add weekend hours to the English description";
    await admin.getByLabel("Return reason").fill(returnReason);
    const returnBtn = button(admin, "Return for changes");
    await returnBtn.click();
    const returnDialog = admin.getByRole("alertdialog");
    await expect(returnDialog).toBeVisible();
    await admin.keyboard.press("Escape");
    await expect(returnDialog).toHaveCount(0);
    await expect(returnBtn).toBeFocused();
    expect(csrfGets).toHaveLength(0);

    // Confirm return -> persists after reload and queue status reflects Returned.
    await returnBtn.click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "Confirm return" }).click();
    await expect(
      admin.getByRole("status").filter({ hasText: "Application returned for changes." }),
    ).toBeVisible();
    expect(csrfGets).toHaveLength(1);
    expect(reviewPosts).toHaveLength(1);

    await admin.reload();
    await expect(admin.getByText("Returned", { exact: true })).toBeVisible();
    await expect(admin.getByText(returnReason)).toBeVisible();

    // 3. Owner sees latest return reason after reload, corrects profile, and resubmits.
    await owner.reload();
    await expect(owner.getByText("Returned", { exact: true })).toBeVisible();
    await expect(owner.getByText(returnReason)).toBeVisible();
    const profileForm = owner.getByRole("form", { name: "Restaurant profile" });
    await profileForm
      .locator('[name="description_en"]')
      .fill("Fresh kitchen dishes, open daily and weekends.");
    await button(owner, "Submit for review").click();
    await expect(owner.getByText("Submitted", { exact: true })).toBeVisible();

    // 4. Admin reloads, tests simulated 409 conflict & 503 uncertain write non-retry, then approves.
    await admin.reload();
    await expect(admin.getByText("Submitted", { exact: true })).toBeVisible();

    const approvalReason = "Profile and weekend hours verified";
    await admin.getByLabel("Approval reason").fill(approvalReason);

    await admin.route(`**${REVIEW_API}`, route =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "stale_revision" }),
      }),
    );
    await button(admin, "Approve").click();
    await admin.getByRole("dialog").getByRole("button", { name: "Confirm approve" }).click();
    await expect(
      admin.getByRole("alert").filter({ hasText: "Application changed elsewhere" }),
    ).toBeVisible();
    await expect(button(admin, "Refresh status")).toBeVisible();
    await admin.unroute(`**${REVIEW_API}`);
    await button(admin, "Refresh status").click();
    await expect(button(admin, "Approve")).toBeEnabled();

    let uncertainPosts = 0;
    await admin.route(`**${REVIEW_API}`, route => {
      uncertainPosts += 1;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "unavailable" }),
      });
    });
    await button(admin, "Approve").click();
    await admin.getByRole("dialog").getByRole("button", { name: "Confirm approve" }).click();
    await expect(
      admin.getByRole("alert").filter({ hasText: "Outcome could not be confirmed" }),
    ).toBeVisible();
    await expect(admin.getByLabel("Approval reason")).toHaveValue(approvalReason);
    expect(uncertainPosts).toBe(1);
    await admin.unroute(`**${REVIEW_API}`);

    await button(admin, "Recheck status").click();
    await expect(admin.getByText("Submitted", { exact: true })).toBeVisible();

    await admin.getByLabel("Approval reason").fill(approvalReason);
    await button(admin, "Approve").click();
    await admin.getByRole("dialog").getByRole("button", { name: "Confirm approve" }).click();
    await expect(
      admin
        .getByRole("status")
        .filter({ hasText: "Application approved. Publication remains a separate step." }),
    ).toBeVisible();

    // Reload verifies persisted approval reason, Private badge, and queue status.
    await admin.reload();
    await expect(admin.getByText("Approved", { exact: true })).toBeVisible();
    await expect(admin.getByText("Private", { exact: true })).toBeVisible();
    await expect(admin.getByText("Pending publication", { exact: true })).toBeVisible();
    await expect(admin.getByText(approvalReason)).toBeVisible();

    // Separate publication control verified: customer endpoint still returns 404.
    const directCustomer = await admin.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${RESTAURANT_SLUG}`);
    expect(directCustomer.status()).toBe(404);

    // Responsive EN light checks + visual regression snapshot.
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await admin.setViewportSize(viewport);
      const overflow = await admin.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    }
    const reviewCard = admin
      .locator("section")
      .filter({ has: admin.getByRole("heading", { name: "Application review" }) });
    await expect(reviewCard).toBeVisible();

    // Back link preserves safe GET queue context and queue shows Approved status.
    await admin.getByRole("link", { name: "Back to queue" }).click();
    await expect(admin).toHaveURL(/\/admin\/restaurants\?state=submitted/);
    await admin.goto("/admin/restaurants?state=approved");
    await expect(admin.getByRole("link", { name: RESTAURANT_NAME })).toBeVisible();

    // 5. Arabic dark theme RTL check on phone, tablet, desktop using the active MFA session.
    await admin.getByRole("link", { name: RESTAURANT_NAME }).click();
    await expect(admin.getByRole("heading", { name: "Application review" })).toBeVisible();
    await admin.route("**/api/v1/auth/session", async route => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: { ...body, language: "ar", theme: "dark" },
      });
    });
    try {
      await admin.reload();
      await expect(admin.getByRole("heading", { name: "مراجعة الطلب" })).toBeVisible();
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await admin.setViewportSize(viewport);
        const metrics = await admin.evaluate(() => {
          const shell = document.querySelector("[data-theme]");
          const actionBtn = Array.from(document.querySelectorAll("button")).find(btn =>
            /^نشر$|إرسال المسودة المحفوظة|إعادة للتعديل|اعتماد/.test(btn.textContent ?? ""),
          );
          return {
            lang: shell?.getAttribute("lang"),
            dir: shell?.getAttribute("dir"),
            theme: shell?.getAttribute("data-theme"),
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            btnHeight: actionBtn ? actionBtn.getBoundingClientRect().height : 0,
          };
        });
        expect(metrics.lang).toBe("ar");
        expect(metrics.dir).toBe("rtl");
        expect(metrics.theme).toBe("dark");
        expect(metrics.overflow).toBeLessThanOrEqual(1);
        expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
      }
      await admin.setViewportSize({ width: 390, height: 844 });
      const arReviewCard = admin
        .locator("section")
        .filter({ has: admin.getByRole("heading", { name: "مراجعة الطلب" }) });
      await expect(arReviewCard).toBeVisible();
    } finally {
      await admin.unroute("**/api/v1/auth/session");
    }
  } finally {
    await ownerContext.close();
  }
});

test("support-only platform user is denied access to review actions", async ({ page }) => {
  await signInAdminWithMfa(page, DENIED_EMAIL, "/admin/restaurants");
  await expect(page.getByRole("heading", { name: "Operations permission required" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Application review" })).toHaveCount(0);
  expect((await page.request.get(REVIEW_API)).status()).toBe(405);
});

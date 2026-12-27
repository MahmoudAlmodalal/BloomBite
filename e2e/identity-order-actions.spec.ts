import { expect, test, type Page } from "@playwright/test";
import { BACKEND } from "./order-helpers";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django before running this spec:
 * - 'order_actions-ops@example.test' (platform grant, operations=True, password=BB02_PASSWORD)
 * - 'order_actions-support@example.test' (platform grant, support=True only, password=BB02_PASSWORD)
 * Fixture endpoint POST `${BACKEND}/fixtures/seed-order-actions` (Bearer BB02_MAIL_KEY) returning 200 JSON:
 *   {
 *     cancellable_order_id: string, // preparing (or overdue awaiting_acceptance)
 *     cash_order_id: string,        // out_for_delivery, picked_up, cash_on_delivery, cash_due, no waiver
 *     case_order_id: string,        // delivery_review, picked_up, cash_due, open cash_discrepancy case
 *     case_id: string,              // open DeliveryCase UUID for case_order_id
 *   }
 */
const OPS_EMAIL = "order_actions-ops@example.test";
const SUPPORT_EMAIL = "order_actions-support@example.test";

type SeededOrders = {
  cancellable_order_id: string;
  cash_order_id: string;
  case_order_id: string;
  case_id: string;
};

async function seedOrderActions(page: Page): Promise<SeededOrders> {
  const response = await page.request.post(`${BACKEND}/fixtures/seed-order-actions`, {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as SeededOrders;
}

async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  lang: "en" | "ar" = "en",
  existingKey?: string,
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true }).fill(email);
  await page.getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  if (!existingKey) {
    await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  }
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  return key;
}

async function sessionInfo(page: Page): Promise<{ id: number; grant_id: number }> {
  const res = await page.request.get("/api/v1/auth/session");
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: number; grant_id: number };
}

test("operations agent resolves delivery case, authorizes cash exception, cancels order, and handles stale conflict", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const seeded = await seedOrderActions(page);

  const actionGets: string[] = [];
  const csrfGets: string[] = [];
  let postSeen = false;
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && url.includes("/api/v1/staff/order-actions")) {
      actionGets.push(url);
    }
    if (req.method() === "POST" && url.includes("/api/v1/staff/order-actions")) {
      postSeen = true;
    }
    if (actionGets.length > 0 && !postSeen && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  await signInAndVerifyMfa(
    page,
    OPS_EMAIL,
    `/admin/orders?order_id=${seeded.case_order_id}`,
    "en",
  );
  await expect(page.getByRole("heading", { name: "Order actions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Resolve delivery case" })).toBeVisible();

  // Bounded read with zero CSRF prefetch before submit.
  expect(actionGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Validation blocks submit without reason or pickup acknowledgement.
  await button(page, "Record decision").click();
  await expect(page.getByText("Choose a decision.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Resolve cash discrepancy case with approve_cash via confirm dialog.
  await page.getByLabel(/Decision/).selectOption("approve_cash");
  await page.getByLabel(/Internal reason for decision/).fill("Approved lower collection");
  await page.getByLabel(/I reviewed this report after driver pickup/).check();
  await button(page, "Record decision").click();
  const approveDialog = page.getByRole("dialog", { name: "Approve lower cash amount" });
  await expect(approveDialog).toBeVisible();
  await approveDialog.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await expect(page.getByText("Delivery decision recorded.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Resolve delivery case" })).toHaveCount(0);
  await expect(page.getByText("Approved lower collection")).toBeVisible();

  // Authorize one-time cash waiver on picked-up COD order.
  await page.goto(`/admin/orders?order_id=${seeded.cash_order_id}`);
  await expect(page.getByRole("heading", { name: "Authorize cash exception" })).toBeVisible();
  await page.getByLabel(/Amount to collect/).fill("25.00");
  await page.getByLabel(/Reason for waiver/).fill("Service discount approved");
  await button(page, "Authorize cash exception").click();
  const cashDialog = page.getByRole("dialog", { name: "Authorize cash exception" });
  await expect(cashDialog).toBeVisible();
  await cashDialog.getByRole("button", { name: "Confirm authorization", exact: true }).click();
  await expect(page.getByText("Cash exception authorized.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Authorize cash exception" })).toHaveCount(0);

  // Stale conflict test: cancel order out-of-band before submitting from the open UI.
  await page.goto(`/admin/orders?order_id=${seeded.cancellable_order_id}`);
  await expect(page.getByRole("heading", { name: "Cancel order" })).toBeVisible();

  const { id: userId, grant_id: grantId } = await sessionInfo(page);
  const csrfRes = await page.request.get("/api/v1/auth/csrf");
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const raceCancel = await page.request.post("/api/v1/staff/order-actions", {
    headers: {
      "X-Identity-ID": String(userId),
      "X-CSRFToken": csrfToken,
    },
    data: {
      grant_id: grantId,
      action: "cancel",
      order_id: seeded.cancellable_order_id,
      reason: "Concurrent tab cancelled first",
    },
  });
  expect(raceCancel.status()).toBe(200);

  await page.getByLabel(/Cancellation reason/).fill("Stale tab cancel attempt");
  await page.getByRole("button", { name: "Cancel order" }).click();
  const cancelDialog = page.getByRole("alertdialog", { name: "Cancel order" });
  await expect(cancelDialog).toBeVisible();
  await cancelDialog.getByRole("button", { name: "Confirm cancel", exact: true }).click();

  await expect(page.getByRole("alert").getByText("State changed")).toBeVisible();
  await button(page, "Reload latest state").click();
  await expect(page.getByRole("region", { name: "Lifecycle events" })
    .getByText("Concurrent tab cancelled first", { exact: true })).toBeVisible();
  await expect(page.getByText("No operations actions are available")).toBeVisible();

  // Legacy fallback link stays reachable.
  await expect(page.getByRole("link", { name: /Legacy timeline/i })).toBeVisible();
});

test("support-only staff cannot view or invoke order actions", async ({ page }) => {
  test.setTimeout(90_000);
  const seeded = await seedOrderActions(page);

  await signInAndVerifyMfa(
    page,
    SUPPORT_EMAIL,
    `/admin/orders?order_id=${seeded.case_order_id}`,
    "en",
  );
  await expect(page.getByRole("heading", { level: 1, name: /Order timeline/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Order actions" })).toHaveCount(0);

  const getDenied = await page.request.get(
    `/api/v1/staff/order-actions?order_id=${seeded.case_order_id}`,
  );
  expect(getDenied.status()).toBe(403);

  const { id: userId, grant_id: grantId } = await sessionInfo(page);
  const csrfRes = await page.request.get("/api/v1/auth/csrf");
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const postDenied = await page.request.post("/api/v1/staff/order-actions", {
    headers: {
      "X-Identity-ID": String(userId),
      "X-CSRFToken": csrfToken,
    },
    data: {
      grant_id: grantId,
      action: "cancel",
      order_id: seeded.cancellable_order_id,
      reason: "Support must be denied",
    },
  });
  expect(postDenied.status()).toBe(403);
});

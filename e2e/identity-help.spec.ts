import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { csrfPost, fixture, placeOrder, prepareOrder, receiptId } from "./order-helpers";

test.describe("customer help and private support cases", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("serves localized FAQs while requiring sign-in for private cases", async ({ page }) => {
    const enFaqs = await page.request.get("/api/v1/account/support/faqs?locale=en");
    expect(enFaqs.status()).toBe(200);
    const arFaqs = await page.request.get("/api/v1/account/support/faqs?locale=ar");
    expect(arFaqs.status()).toBe(200);

    const casesRes = await page.request.get("/api/v1/account/support/cases");
    expect(casesRes.status()).toBe(401);

    await page.goto("/en/help");
    await expect(page.getByRole("heading", { name: "Help & support" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByText("How do cancellations and refunds work?", { exact: true })).toBeVisible();

    await page.goto("/help");
    await expect(page.locator("[dir='rtl']")).toBeVisible();
    await expect(page.getByRole("heading", { name: "المساعدة والدعم" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "يلزم تسجيل الدخول" })).toBeVisible();
    await expect(page.getByText("كيف تتم عمليات الإلغاء والاسترداد؟", { exact: true })).toBeVisible();
  });

  test("supports English order help, persisted case history, reference lookup, and foreign rejection", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const orderRef = await placeOrder(page);
    const orderId = receiptId(page);
    const privateMessage = "Please confirm my payment status for this order.";

    await page.goto("/en/help");
    const orderPicker = page.getByRole("region", { name: "Need help with an order?" });
    await orderPicker.getByRole("link").filter({ hasText: orderRef }).click();
    await expect(page).toHaveURL(new RegExp(`/en/help\\?order=${orderId}$`));

    const newCaseSection = page.getByRole("region", { name: "Report an issue with this order" });
    await expect(newCaseSection.getByText(orderRef, { exact: true })).toBeVisible();
    await expect(newCaseSection.getByRole("link", { name: "View order details" })).toHaveAttribute(
      "href",
      `/en/orders/${orderId}`,
    );

    const faqSection = page.getByRole("region", { name: "Frequently asked questions" });
    await faqSection.locator("summary").filter({ hasText: "How do cancellations and refunds work?" }).click();
    await expect(faqSection.getByText("Relevant", { exact: true })).toBeVisible();
    await faqSection.getByRole("button", { name: "Use this topic for your case" }).click();

    await newCaseSection.getByLabel("Summary (optional)").fill("Receipt question");
    await newCaseSection.getByLabel("Private message").fill(privateMessage);
    await newCaseSection.getByRole("button", { name: "Open support case" }).click();

    await expect(page).toHaveURL(/\/en\/help\?case=SC-[A-F0-9]{8}$/);
    const caseRef = new URL(page.url()).searchParams.get("case")!;
    expect(caseRef).toMatch(/^SC-[A-F0-9]{8}$/);

    const detailSection = page.getByRole("region", { name: "Support case", exact: true });
    await expect(detailSection.getByText(caseRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText(orderRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText("Open", { exact: true })).toBeVisible();
    await expect(detailSection.getByText(privateMessage, { exact: true })).toBeVisible();

    await page.reload();
    await expect(detailSection.getByText(caseRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText(orderRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText("Open", { exact: true })).toBeVisible();
    await expect(detailSection.getByText(privateMessage, { exact: true })).toBeVisible();

    const historySection = page.getByRole("region", { name: "Your support cases" });
    const historyCard = historySection.getByRole("link").filter({ hasText: caseRef });
    await expect(historyCard).toContainText(orderRef);
    await expect(historyCard).toContainText("Open");
    await expect(historyCard).toContainText(privateMessage);

    await page.goto("/en/help");
    await historySection.getByLabel("Find case by reference").fill(caseRef.toLowerCase());
    await button(page, "Open case").click();
    await expect(page).toHaveURL(new RegExp(`/en/help\\?case=${caseRef}$`));
    await expect(detailSection.getByText(privateMessage, { exact: true })).toBeVisible();

    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await signIn(otherPage, "second@example.test");

      const listRes = await otherPage.request.get("/api/v1/account/support/cases");
      expect(listRes.status()).toBe(200);
      const listBody = (await listRes.json()) as { cases: { reference: string }[] };
      expect(listBody.cases.some(row => row.reference === caseRef)).toBe(false);

      const refRes = await otherPage.request.get(
        `/api/v1/account/support/cases?reference=${encodeURIComponent(caseRef)}`,
      );
      expect(refRes.status()).toBe(404);

      const orderFilterRes = await otherPage.request.get(
        `/api/v1/account/support/cases?order=${encodeURIComponent(orderId)}`,
      );
      expect(orderFilterRes.status()).toBe(404);

      const openForeignRes = await csrfPost(otherPage, "account/support/cases", {
        order_id: orderId,
        topic: "other",
        message: "Attempting foreign order case",
        submission_key: `foreign-${Date.now()}`,
        locale: "en",
      });
      expect(openForeignRes.status()).toBe(404);

      await otherPage.goto(`/en/help?case=${caseRef}`);
      await expect(otherPage.getByRole("heading", { name: "Case not found" })).toBeVisible();
      await expect(otherPage.getByText(privateMessage)).toHaveCount(0);
      await expect(otherPage.getByText(orderRef)).toHaveCount(0);

      await otherPage.goto(`/help?case=${caseRef}`);
      await expect(otherPage.getByRole("heading", { name: "طلب الدعم غير موجود" })).toBeVisible();
      await expect(otherPage.getByText(privateMessage)).toHaveCount(0);

      await otherPage.goto(`/en/help?order=${orderId}`);
      await expect(otherPage.getByRole("heading", { name: "Order not found" })).toBeVisible();
      await expect(otherPage.getByRole("button", { name: "Open support case" })).toHaveCount(0);
    } finally {
      await otherContext.close();
    }
  });

  test("supports Arabic help journey and persists Arabic case after refresh", async ({ page }) => {
    await prepareOrder(page);
    const orderRef = await placeOrder(page);
    const orderId = receiptId(page);
    const arabicMessage = "تأخر تأكيد الطلب قليلًا وأرغب بالمتابعة.";

    await page.goto(`/help?order=${orderId}`);
    await expect(page.locator("[dir='rtl']")).toBeVisible();
    await expect(page.getByRole("heading", { name: "المساعدة والدعم" })).toBeVisible();

    const newCaseSection = page.getByRole("region", { name: "الإبلاغ عن مشكلة في هذا الطلب" });
    await expect(newCaseSection.getByText(orderRef, { exact: true })).toBeVisible();
    await expect(newCaseSection.getByText("مقهى", { exact: true })).toBeVisible();

    const faqSection = page.getByRole("region", { name: "الأسئلة الشائعة" });
    await expect(faqSection.getByText("ذو صلة", { exact: true })).toBeVisible();

    await newCaseSection.getByLabel("موضوع المشكلة").selectOption("delivery_issue");
    await newCaseSection.getByLabel("الرسالة الخاصة").fill(arabicMessage);
    await newCaseSection.getByRole("button", { name: "فتح طلب دعم" }).click();

    await expect(page).toHaveURL(/\/help\?case=SC-[A-F0-9]{8}$/);
    const caseRef = new URL(page.url()).searchParams.get("case")!;

    await page.reload();
    const detailSection = page.getByRole("region", { name: "طلب الدعم", exact: true });
    await expect(detailSection.getByText(caseRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText(orderRef, { exact: true })).toBeVisible();
    await expect(detailSection.getByText("مفتوح", { exact: true })).toBeVisible();
    await expect(detailSection.getByText(arabicMessage, { exact: true })).toBeVisible();

    const historySection = page.getByRole("region", { name: "سجل طلبات الدعم" });
    const historyCard = historySection.getByRole("link").filter({ hasText: caseRef });
    await expect(historyCard).toContainText(orderRef);
    await expect(historyCard).toContainText("مفتوح");
    await expect(historyCard).toContainText(arabicMessage);
  });
});

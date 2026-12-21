import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

const LOCALES = [
  { lang: "ar", dir: "rtl" },
  { lang: "en", dir: "ltr" },
] as const;

const THEMES = ["light", "dark"] as const;

for (const { lang, dir } of LOCALES) {
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      test(`design-system ${lang}/${theme}/${vp.name}: tokens, direction, overflow, touch targets`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(`/design-system?lang=${lang}&theme=${theme}&state=ready`);

        const shell = page.locator(`[data-theme="${theme}"][lang="${lang}"]`);
        await expect(shell).toBeVisible();
        await expect(shell).toHaveAttribute("dir", dir);

        const metrics = await page.evaluate(themeName => {
          const rootStyles = getComputedStyle(document.documentElement);
          const shellEl = document.querySelector(`[data-theme="${themeName}"]`) as HTMLElement;
          const shellStyles = getComputedStyle(shellEl);
          const scrollRegion = document.querySelector('[role="region"]') as HTMLElement | null;
          const buttonsAndInputs = Array.from(
            shellEl.querySelectorAll<HTMLElement>(
              "header a, header button, main button, main input, main select",
            ),
          ).filter(el => el.getClientRects().length > 0);
          const smallTargets = buttonsAndInputs
            .map(el => ({
              label: el.getAttribute("aria-label") || el.textContent?.trim() || el.tagName,
              height: el.getBoundingClientRect().height,
            }))
            .filter(item => item.height < 47.5);
          return {
            touchToken: rootStyles.getPropertyValue("--bb-size-touchtarget").trim(),
            inputToken: rootStyles.getPropertyValue("--bb-size-input-default").trim(),
            bg: shellStyles.backgroundColor,
            pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
            tableScrollWidth: scrollRegion?.scrollWidth ?? 0,
            tableClientWidth: scrollRegion?.clientWidth ?? 0,
            smallTargets,
          };
        }, theme);

        expect(metrics.touchToken).toBe("48px");
        expect(metrics.inputToken).toBe("56px");
        if (theme === "light") {
          expect(metrics.bg).toBe("rgb(249, 250, 251)");
        } else {
          expect(metrics.bg).toBe("rgb(21, 24, 30)");
        }
        expect(metrics.pageOverflow).toBeLessThanOrEqual(1);
        expect(metrics.smallTargets).toEqual([]);

        if (vp.name === "phone") {
          expect(metrics.tableScrollWidth).toBeGreaterThan(metrics.tableClientWidth);
        }

        const refSpan = page.locator('[dir="ltr"]').filter({ hasText: "BB-2026-0412" }).first();
        await expect(refSpan).toHaveAttribute("dir", "ltr");
        const exactAmount = page.locator('[dir="ltr"]').filter({ hasText: "318.95 ILS" }).first();
        await expect(exactAmount).toHaveAttribute("dir", "ltr");
        const negativeFee = page.locator('[dir="ltr"]').filter({ hasText: "-25.75 ILS" }).first();
        await expect(negativeFee).toHaveAttribute("dir", "ltr");
      });
    }
  }
}

test("ConfirmDialog traps Tab focus, closes on Escape, and restores focus to trigger", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/design-system?lang=ar&theme=dark&state=ready");

  const holdTrigger = page.getByRole("button", { name: "تعليق الدفعة" });
  await holdTrigger.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();

  const cancelBtn = dialog.getByRole("button", { name: "إبقاء نشطة" });
  await expect(cancelBtn).toBeFocused();

  // Cycle forward and backward across focusable elements; focus must stay inside dialog.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => {
      const dlg = document.querySelector("dialog[open]");
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    expect(inside).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  const stillInside = await page.evaluate(() => {
    const dlg = document.querySelector("dialog[open]");
    return Boolean(dlg && dlg.contains(document.activeElement));
  });
  expect(stillInside).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(holdTrigger).toBeFocused();

  // Standard confirm dialog path.
  const approveTrigger = page.getByRole("button", { name: "اعتماد الدفعة" });
  await approveTrigger.click();
  const approveDialog = page.getByRole("dialog");
  await expect(approveDialog).toBeVisible();
  await approveDialog.getByRole("button", { name: "تأكيد الاعتماد" }).click();
  await expect(approveDialog).not.toBeVisible();
  await expect(approveTrigger).toBeFocused();
  await expect(page.getByRole("status")).toContainText("BB-2026-0412");
});

test("mobile drawer opens, closes on Escape, and returns focus to menu button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/design-system?lang=en&theme=light&state=ready");

  const menuButton = page.getByRole("button", { name: "Open navigation menu" });
  await menuButton.click();
  const drawer = page.getByRole("dialog", { name: "Dashboard navigation" });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).not.toBeVisible();
  await expect(menuButton).toBeFocused();
});

test("field error links via aria-describedby and preserves valid user input", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/design-system?lang=en&theme=light&state=ready");

  const referenceInput = page.getByLabel(/Settlement reference/);
  const emailInput = page.getByLabel(/Finance email/);
  const amountInput = page.getByLabel(/Amount \(ILS\)/);
  const noteInput = page.getByLabel(/Review note/);

  await referenceInput.fill("SET-2026-12-099");
  await emailInput.fill("ops@bloombite.test");
  await noteInput.fill("Keep this note intact");
  await amountInput.fill("invalid");

  await page.getByRole("button", { name: "Save adjustment" }).click();

  await expect(amountInput).toHaveAttribute("aria-invalid", "true");
  const describedBy = await amountInput.getAttribute("aria-describedby");
  expect(describedBy).toContain("ds-amount-error");
  await expect(page.locator("#ds-amount-error")).toHaveRole("alert");

  await expect(referenceInput).toHaveValue("SET-2026-12-099");
  await expect(emailInput).toHaveValue("ops@bloombite.test");
  await expect(noteInput).toHaveValue("Keep this note intact");
  await expect(amountInput).toHaveValue("invalid");
});

test("filters narrow rows and Clear restores the full batch", async ({ page }) => {
  await page.goto("/design-system?lang=en&theme=light&state=ready");

  await page.getByLabel("Search").fill("Yasmin");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText("BB-2026-0419");

  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(4);
});

test("loading, empty, denied, error retry, and conflict states render cleanly", async ({ page }) => {
  await page.goto("/design-system?lang=ar&theme=light&state=loading");
  await expect(page.locator("main").getByRole("status")).toContainText("جارٍ تحميل دفعة التسوية");

  await page.goto("/design-system?lang=en&theme=dark&state=empty");
  await expect(page.getByText("No settlement batches match")).toBeVisible();

  await page.goto("/design-system?lang=ar&theme=dark&state=denied");
  await expect(page.locator("main").getByRole("alert")).toContainText("403");
  await expect(page.locator('[dir="ltr"]').filter({ hasText: "403" })).toHaveAttribute("dir", "ltr");

  await page.goto("/design-system?lang=en&theme=light&state=error");
  await expect(page.locator("main").getByRole("alert")).toContainText("503");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Batch summary")).toBeVisible();

  await page.goto("/design-system?lang=ar&theme=light&state=conflict");
  await expect(page.locator("main").getByRole("alert")).toContainText("تم تحديث الدفعة");
});

test("DriverBalance renders loading, error retry, empty, and shift table with exact decimals", async ({
  page,
}) => {
  let balanceCall = 0;
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({
      json: {
        id: 7,
        email: "driver@example.test",
        language: "en",
        theme: "light",
        mfa_verified: false,
        grant_id: 11,
        grants: [{ id: 11, role: "driver" }],
      },
    }),
  );
  await page.route("**/api/v1/delivery/balance*", async route => {
    balanceCall += 1;
    if (balanceCall === 1) {
      await new Promise(resolve => setTimeout(resolve, 150));
      return route.fulfill({ status: 503, json: { error: "unavailable" } });
    }
    if (balanceCall === 2) {
      return route.fulfill({ json: { shifts: [] } });
    }
    return route.fulfill({
      json: {
        shifts: [
          {
            currency: "ILS",
            earnings_pending_count: 1,
            delivery_earnings: "18.50",
            cash_owed: "45.00",
            disputed_amount: "0.00",
            trips: [
              {
                order_reference: "ORD-1001",
                delivery_earnings: "18.50",
                cash_owed: "20.00",
                disputed_amount: "0.00",
              },
              {
                order_reference: "ORD-1002",
                delivery_earnings: null,
                cash_owed: "25.00",
                disputed_amount: "0.00",
              },
            ],
          },
        ],
      },
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/account");
  await expect(page.getByText("Shift balance")).toBeVisible();
  await expect(page.locator("main").getByRole("status")).toContainText("Loading…");
  await expect(page.locator("main").getByRole("alert")).toContainText("Balance unavailable");

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No deliveries on this date")).toBeVisible();

  await page.getByLabel("Delivery date (UTC)").fill("2026-12-19");
  await expect(page.locator("caption")).toContainText("ILS");
  await expect(page.locator("th[dir='ltr']").filter({ hasText: "ORD-1001" })).toHaveAttribute(
    "dir",
    "ltr",
  );
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
  await expect(page.getByText("18.50").first()).toBeVisible();
  await expect(page.getByText("Trips awaiting earnings · 1")).toBeVisible();
  const overflow = await page.evaluate(() => {
    const region = document.querySelector('[role="region"]') as HTMLElement | null;
    return {
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      tableScrollsInternally: Boolean(region && region.scrollWidth > region.clientWidth),
    };
  });
  expect(overflow.pageOverflow).toBeLessThanOrEqual(1);
  expect(overflow.tableScrollsInternally).toBe(true);
});

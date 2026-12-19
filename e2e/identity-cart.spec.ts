import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

async function clearServerCart(page: Page) {
  const res = await page.request.get("/api/v1/account/cart");
  expect(res.ok()).toBe(true);
  const current = await res.json();
  if (current.lines.length === 0) return;
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const cleared = await page.request.post("/api/v1/account/cart", {
    headers: { "X-CSRFToken": csrfToken },
    data: { revision: current.revision, mutation_id: `clear-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, lines: [] },
  });
  expect(cleared.ok()).toBe(true);
}

async function signOut(page: Page) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const res = await page.request.post("/api/v1/auth/logout", {
    headers: { "X-CSRFToken": csrfToken },
    data: {},
  });
  expect(res.ok()).toBe(true);
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
}

async function addDishFromMenu(page: Page, slug: string, dishName: string) {
  await page.goto(`/en/restaurants/${slug}`);
  await page.getByRole("link", { name: dishName }).click();
  await expect(button(page, "Add to cart")).toBeEnabled();
  await button(page, "Add to cart").click();
}

async function signInFromCart(page: Page, email: string) {
  await page.getByRole("link", { name: "Sign in to checkout" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?returnTo=%2Fcart/);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL("/en/cart");
}

async function publishWingsExtra(page: Page) {
  await signIn(page, "menu-manager@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await button(page, "Edit menu").click();
  await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();
  await button(page, "Add choice group").click();
  await page.getByLabel("Group name in English").fill("Extras");
  await page.getByLabel("Group name in Arabic").fill("إضافات");
  await page.getByLabel("Choice name in English").fill("Sauce");
  await page.getByLabel("Choice name in Arabic").fill("صلصة");
  await page.getByLabel("Price adjustment").fill("2.25");
  await button(page, "Save menu draft").click();
  await expect(page.getByText("Menu draft saved.")).toBeVisible();
  await button(page, "Publish menu").click();
  await expect(page.getByText("Menu published.")).toBeVisible();
  await signOut(page);
}

async function removeWingsExtra(page: Page) {
  await signIn(page, "menu-manager@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await button(page, "Edit menu").click();
  await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();
  const removeButtons = page.getByRole("button", { name: "Remove group" });
  while ((await removeButtons.count()) > 0) {
    await removeButtons.first().click();
  }
  await button(page, "Save menu draft").click();
  await expect(page.getByText("Menu draft saved.")).toBeVisible();
  await button(page, "Publish menu").click();
  await expect(page.getByText("Menu published.")).toBeVisible();
  await signOut(page);
}

test("cross-device persistence, account isolation, and stale revision recovery", async ({ browser }) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const ctxOther = await browser.newContext();
  const device1 = await ctx1.newPage();
  const device2 = await ctx2.newPage();
  const otherCustomer = await ctxOther.newPage();

  try {
    await signIn(device1, "cart@example.test");
    await clearServerCart(device1);
    await addDishFromMenu(device1, "samboro-ramen", "Chicken Ramen");
    await expect(device1).toHaveURL("/en/cart");
    await expect(device1.getByRole("article")).toHaveCount(1);
    await expect(device1.getByRole("article")).toContainText("1 × Chicken Ramen");
    await expect(device1.getByRole("article")).toContainText("49.00 ILS");
    await expect(device1.getByRole("link", { name: "Proceed to checkout" })).toHaveAttribute("href", "/en/checkout");

    // Second device signed in to the same account sees the saved cart.
    await signIn(device2, "cart@example.test");
    await device2.goto("/en/cart");
    await expect(device2.getByRole("article")).toContainText("1 × Chicken Ramen");
    await expect(device2.getByRole("article")).toContainText("49.00 ILS");

    // Different customer account is completely isolated.
    await signIn(otherCustomer, "cart2@example.test");
    await clearServerCart(otherCustomer);
    await otherCustomer.goto("/en/cart");
    await expect(otherCustomer.getByText("Your cart is empty")).toBeVisible();
    await expect(otherCustomer.getByRole("article")).toHaveCount(0);

    // Concurrent edit: device2 advances revision, device1 hits 409 stale_cart and reloads safely.
    await device2.getByRole("button", { name: "Increase quantity" }).click();
    await expect(device2.getByRole("article")).toContainText("2 × Chicken Ramen");
    await expect(device2.getByRole("article")).toContainText("98.00 ILS");

    await device1.getByRole("button", { name: "Increase quantity" }).click();
    await expect(device1.locator("main").getByRole("alert")).toContainText("updated on another device");
    await button(device1, "Reload cart").click();
    await expect(device1.getByRole("article")).toContainText("2 × Chicken Ramen");
    await expect(device1.getByRole("article")).toContainText("98.00 ILS");
  } finally {
    await ctx1.close();
    await ctx2.close();
    await ctxOther.close();
  }
});

test("editing choices merges identical configurations, bounds quantity, and removes to empty", async ({ page, browser }) => {
  // Ensure Crispy Chicken Wings has a selectable choice group and restore afterwards.
  const productRes = await page.request.get("http://127.0.0.1:3211/api/v1/restaurants/samboro-ramen");
  const menuData = await productRes.json();
  const wingsItem = menuData.sections.flatMap((s: { items: { id: string; name: { en: string } }[] }) => s.items)
    .find((i: { name: { en: string } }) => i.name.en === "Crispy Chicken Wings");
  const detailRes = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${menuData.id}/products/${wingsItem.id}`);
  const detail = await detailRes.json();
  let addedWingsExtra = false;
  if (!detail.groups?.length) {
    const managerCtx = await browser.newContext();
    const managerPage = await managerCtx.newPage();
    try {
      await publishWingsExtra(managerPage);
      addedWingsExtra = true;
    } finally {
      await managerCtx.close();
    }
  }

  try {
    await signIn(page, "cart@example.test");
    await clearServerCart(page);

    // Add plain wings (qty 1, 18.00 ILS).
    await addDishFromMenu(page, "samboro-ramen", "Crispy Chicken Wings");
    await expect(page).toHaveURL("/en/cart");
    await expect(page.getByRole("article")).toContainText("1 × Crispy Chicken Wings");

    // Add wings with Sauce (qty 2, 40.50 ILS).
    await page.goto("/en/restaurants/samboro-ramen");
    await page.getByRole("link", { name: "Crispy Chicken Wings" }).click();
    await page.getByRole("checkbox", { name: /Sauce/ }).check();
    await button(page, "Increase quantity").click();
    await button(page, "Add to cart").click();
    await expect(page).toHaveURL("/en/cart");
    await expect(page.getByRole("article")).toHaveCount(2);

    // Edit plain line to add Sauce -> atomically merges with the Sauce line (qty 3, 60.75 ILS).
    const firstLine = page.getByRole("article").first();
    await firstLine.getByRole("link", { name: "Edit choices" }).click();
    await expect(page).toHaveURL(/edit=/);
    await page.getByRole("checkbox", { name: /Sauce/ }).check();
    await button(page, "Update cart").click();
    await expect(page).toHaveURL("/en/cart");
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("article")).toContainText("3 × Crispy Chicken Wings");
    await expect(page.getByRole("article")).toContainText("Sauce");
    await expect(page.getByRole("article")).toContainText("60.75 ILS");

    // Quantity controls adjust subtotal and lower bound disables decrease at 1.
    await button(page, "Decrease quantity").click();
    await expect(page.getByRole("article")).toContainText("2 × Crispy Chicken Wings");
    await expect(page.getByRole("article")).toContainText("40.50 ILS");
    await button(page, "Decrease quantity").click();
    await expect(page.getByRole("article")).toContainText("1 × Crispy Chicken Wings");
    await expect(button(page, "Decrease quantity")).toBeDisabled();

    // Removing the last line returns to the empty state without checkout CTA.
    await button(page, "Remove").click();
    await expect(page.getByText("Your cart is empty")).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse restaurants" })).toBeVisible();
    await expect(page.getByRole("link", { name: /checkout/i })).toHaveCount(0);
  } finally {
    if (addedWingsExtra) {
      const managerCtx = await browser.newContext();
      const managerPage = await managerCtx.newPage();
      try {
        await removeWingsExtra(managerPage);
      } finally {
        await managerCtx.close();
      }
    }
  }
});

test("restaurant replacement warns before replacing and cancels safely", async ({ page }) => {
  await signIn(page, "cart@example.test");
  await clearServerCart(page);

  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("Chicken Ramen");

  // Try adding from quote-cafe -> alertdialog appears.
  await addDishFromMenu(page, "quote-cafe", "Lentil Soup");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Replace your cart?");

  // Cancel leaves original cart untouched.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Chicken Ramen");

  // Confirm replaces cart atomically in one request.
  await addDishFromMenu(page, "quote-cafe", "Lentil Soup");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Replace cart" }).click();
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Lentil Soup");
  await expect(page.getByRole("article")).toContainText("51.25 ILS");
});

test("reconciles guest cart on sign-in with idempotent retry, same-restaurant merge, and cross-restaurant review", async ({ page }) => {
  // Start with a clean saved cart for cart@example.test.
  await signIn(page, "cart@example.test");
  await clearServerCart(page);
  await signOut(page);

  // Case A + duplicate mutation retry idempotency:
  // Guest adds Chicken Ramen, signs in; server accepts the POST once but response is dropped.
  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");

  const mutationIds: string[] = [];
  let droppedOnce = false;
  await page.route("**/api/v1/account/cart", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      mutationIds.push(body.mutation_id);
      if (!droppedOnce) {
        droppedOnce = true;
        // Let Django commit the mutation, then drop the response to simulate a lost ack.
        await route.fetch();
        await route.abort("connectionreset");
        return;
      }
    }
    await route.continue();
  });

  await signInFromCart(page, "cart@example.test");
  await expect(page.locator("main").getByRole("alert")).toContainText("Could not save your guest cart");
  await expect(button(page, "Retry import")).toBeVisible();
  const preservedGuest = await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"));
  expect(preservedGuest).not.toBeNull();

  await button(page, "Retry import").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("49.00 ILS");
  await expect(page.getByRole("link", { name: "Proceed to checkout" })).toBeVisible();
  expect(mutationIds.length).toBe(2);
  expect(mutationIds[0]).toBe(mutationIds[1]);
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();
  await page.unroute("**/api/v1/account/cart");

  // Case B: Reload with empty guest cart leaves saved cart untouched.
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByText("Choose how to handle your carts")).toHaveCount(0);

  // Case C: Both non-empty & same restaurant -> conflict review with Merge, Keep saved, Replace.
  await signOut(page);
  await page.goto("/en/restaurants/samboro-ramen");
  await page.getByRole("link", { name: "Chicken Ramen" }).click();
  await button(page, "Increase quantity").click();
  await button(page, "Add to cart").click();
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("2 × Chicken Ramen");

  await signInFromCart(page, "cart@example.test");
  await expect(page.getByText("Choose how to handle your carts")).toBeVisible();
  await expect(page.getByRole("region", { name: /Saved cart/ })).toContainText("49.00 ILS");
  await expect(page.getByRole("region", { name: /Guest cart/ })).toContainText("98.00 ILS");
  await button(page, "Merge carts").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("3 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("147.00 ILS");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();

  // Case D (Keep saved): Both non-empty & different restaurants -> NO Merge button.
  await signOut(page);
  await addDishFromMenu(page, "quote-cafe", "Lentil Soup");
  await expect(page).toHaveURL("/en/cart");
  await signInFromCart(page, "cart@example.test");
  await expect(page.getByText("One cart can only contain items from one restaurant")).toBeVisible();
  await expect(button(page, "Merge carts")).toHaveCount(0);
  await button(page, "Keep saved cart").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("3 × Chicken Ramen");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();

  // Case D (Replace with guest): replaces saved cart atomically.
  await signOut(page);
  await addDishFromMenu(page, "quote-cafe", "Lentil Soup");
  await expect(page).toHaveURL("/en/cart");
  await signInFromCart(page, "cart@example.test");
  await expect(button(page, "Merge carts")).toHaveCount(0);
  await button(page, "Replace with guest cart").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Lentil Soup");
  await expect(page.getByRole("article")).toContainText("51.25 ILS");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();
});

test("sign-in via /en/sign-in preserves guest cart and /en/checkout redirects to reconcile", async ({ page }) => {
  await signIn(page, "cart@example.test");
  await clearServerCart(page);
  await signOut(page);

  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");

  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill("cart@example.test");
  await page.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL("/en/account");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).not.toBeNull();

  await page.goto("/en/checkout");
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("49.00 ILS");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();
});

test("failed restaurant replacement preserves the original meal", async ({ page }) => {
  await signIn(page, "cart@example.test");
  await clearServerCart(page);
  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");

  await page.route("**/api/v1/account/cart", async route => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "failed" }) });
      return;
    }
    await route.continue();
  });

  await addDishFromMenu(page, "quote-cafe", "Lentil Soup");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Replace cart" }).click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();

  await page.unroute("**/api/v1/account/cart");
  await page.goto("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("49.00 ILS");
});

test("stale 409 during guest cart reconciliation preserves guest cart and recovers on reload", async ({ page }) => {
  await signIn(page, "cart@example.test");
  await clearServerCart(page);
  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");
  await signOut(page);

  await addDishFromMenu(page, "samboro-ramen", "Chicken Ramen");
  await expect(page).toHaveURL("/en/cart");

  let conflictOnce = false;
  await page.route("**/api/v1/account/cart", async route => {
    if (route.request().method() === "POST" && !conflictOnce) {
      conflictOnce = true;
      await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "stale_cart" }) });
      return;
    }
    await route.continue();
  });

  await signInFromCart(page, "cart@example.test");
  await expect(page.getByText("Choose how to handle your carts")).toBeVisible();
  await button(page, "Merge carts").click();
  await expect(page.locator("main").getByRole("alert")).toContainText("updated on another device");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).not.toBeNull();

  await page.unroute("**/api/v1/account/cart");
  await button(page, "Reload cart").click();
  await expect(page.getByText("Choose how to handle your carts")).toBeVisible();
  await button(page, "Merge carts").click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("2 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("98.00 ILS");
  expect(await page.evaluate(() => sessionStorage.getItem("bloombite-guest-cart"))).toBeNull();
});

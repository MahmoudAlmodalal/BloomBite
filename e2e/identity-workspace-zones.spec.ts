import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

async function confirmAndCheckCoverage(
  page: Page,
  restaurantId: string,
  latitude: string,
  longitude: string,
) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const confirm = await page.request.post("/api/v1/delivery/confirm", {
    headers: { "X-CSRFToken": csrfToken },
    data: {
      address: "Coverage check street",
      instructions: "Main entrance",
      latitude,
      longitude,
    },
  });
  expect(confirm.ok()).toBe(true);
  const { destination } = await confirm.json();
  const check = await page.request.post("/api/v1/delivery/coverage", {
    headers: { "X-CSRFToken": csrfToken },
    data: { restaurant_id: restaurantId, destination },
  });
  expect(check.ok()).toBe(true);
  return check.json();
}

test("owner manages delivery areas on /workspace/zones with bounded fetches and rejects foreign edits", async ({
  page,
}) => {
  await signIn(page, "other-owner@example.test");
  await button(page, "Restaurant · Other").click();
  await expect(page.getByRole("link", { name: "Workspace overview" })).toBeVisible();
  await page.getByRole("link", { name: "Workspace overview" }).click();
  await expect(page).toHaveURL(/\/workspace$/);

  let deliveryReads = 0;
  page.on("request", request => {
    if (request.method() === "GET" && request.url().includes("/api/v1/workspace/delivery")) {
      deliveryReads += 1;
    }
  });

  await page.goto("/workspace/zones");
  const area = page.getByRole("combobox", { name: "Market" });
  await expect(area).toBeVisible();
  await expect(area).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Harbor" })).toHaveCount(0);
  await expect(area.locator("option")).toHaveText(["No delivery", "Restaurant delivery"]);
  expect(deliveryReads).toBe(1);

  await area.selectOption("merchant");
  await expect(page.getByText("Fee 8.50 ILS · Minimum 35.00 ILS")).toBeVisible();
  await button(page, "Save delivery").click();
  await expect(page.getByText("Delivery saved.")).toBeVisible();

  await page.reload();
  await expect(area).toHaveValue("merchant");

  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const { grant_id } = await (await page.request.get("/api/v1/auth/session")).json();
  const foreign = await page.request.post("/api/v1/workspace/delivery", {
    headers: { "X-CSRFToken": csrfToken },
    data: { grant_id, zone_id: 1, revision: 1, mode: "platform" },
  });
  expect(foreign.status()).toBe(404);

  const stale = await page.request.post("/api/v1/workspace/delivery", {
    headers: { "X-CSRFToken": csrfToken },
    data: {
      grant_id,
      zone_id: (await (await page.request.get(`/api/v1/workspace/delivery?grant_id=${grant_id}`)).json()).zones[0].id,
      revision: 1,
      mode: "",
    },
  });
  expect(stale.status()).toBe(409);

  await page.reload();
  await expect(area).toHaveValue("merchant");

  // Simulate uncertain write (transport abort) and verify selection is retained until rechecked.
  await area.selectOption("");
  await page.route("**/api/v1/workspace/delivery", route => {
    if (route.request().method() === "POST") return route.abort();
    return route.continue();
  });
  await button(page, "Save delivery").click();
  await expect(page.getByRole("alert").filter({ hasText: "recheck" })).toBeVisible();
  await expect(area).toHaveValue("");
  await page.unroute("**/api/v1/workspace/delivery");
  await button(page, "Recheck saved areas").click();
  await expect(area).toHaveValue("merchant");

  // Restore fixture state cleanly for subsequent runs.
  await area.selectOption("");
  await button(page, "Save delivery").click();
  await expect(page.getByText("Delivery saved.")).toBeVisible();
});

for (const role of ["owner", "manager"]) {
  test(`${role} toggle reflects in live checkout coverage for eligible and ineligible addresses`, async ({
    page,
  }) => {
    await signIn(page, `menu-${role}@example.test`);
    await button(page, "Restaurant · Samboro Ramen").click();
    await expect(page.getByRole("link", { name: "Workspace overview" })).toBeVisible();
    const session = await (await page.request.get("/api/v1/auth/session")).json();
    const grant = session.grants.find((item: { id: number }) => item.id === session.grant_id);
    const restaurantId: string = grant.restaurant_id;

    await expect(page.getByRole("combobox", { name: "Harbor" })).toBeVisible();
    if (role === "manager") await expect(page.getByLabel("Team email")).toHaveCount(0);
    await page.goto("/workspace");
    await page.locator('a[href="/workspace/zones"]').click();
    const harbor = page.getByRole("combobox", { name: "Harbor" });
    await expect(harbor).toHaveValue("platform");

    expect(await confirmAndCheckCoverage(page, restaurantId, "31.5", "34.5")).toMatchObject({
      eligible: true,
      mode: "platform",
      fee: "8.50",
      minimum_subtotal: "35.00",
      currency: "ILS",
    });
    expect(await confirmAndCheckCoverage(page, restaurantId, "33.5", "34.5")).toEqual({
      eligible: false,
    });

    await harbor.selectOption("");
    await button(page, "Save delivery").click();
    await expect(page.getByText("Delivery saved.")).toBeVisible();
    expect(await confirmAndCheckCoverage(page, restaurantId, "31.5", "34.5")).toEqual({
      eligible: false,
    });

    await harbor.selectOption("platform");
    await button(page, "Save delivery").click();
    await expect(page.getByText("Delivery saved.")).toBeVisible();
    expect(await confirmAndCheckCoverage(page, restaurantId, "31.5", "34.5")).toMatchObject({
      eligible: true,
      mode: "platform",
    });
  });
}

test("kitchen is denied /workspace/zones without calling the delivery API", async ({
  page,
}) => {
  await signIn(page, "quote-kitchen@example.test");
  await button(page, "Restaurant · Quote Cafe").click();
  await expect(page.getByRole("link", { name: "Workspace overview" })).toBeVisible();

  let deliveryCalls = 0;
  page.on("request", request => {
    if (request.url().includes("/api/v1/workspace/delivery")) deliveryCalls += 1;
  });

  await page.goto("/workspace/zones");
  await expect(page.getByRole("heading", { name: "Owner or manager access required" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Cafe" })).toHaveCount(0);
  expect(deliveryCalls).toBe(0);
});

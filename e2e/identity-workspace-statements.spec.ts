import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

const route = "/workspace/statements";
const endpoint = "/api/v1/workspace/statements";

test("owner filters a statement, reloads, downloads CSV and loses access after switching", async ({ page }) => {
  await signIn(page, "menu-owner@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await page.getByRole("link", { name: "Workspace overview" }).click();
  let reads = 0;
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === endpoint && url.searchParams.get("format") === "json") reads++;
  });
  await page.getByRole("link", { name: "Restaurant statements", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Statement totals" })).toBeVisible();
  expect(reads).toBe(1);
  const start = page.getByLabel("Start (UTC)");
  await start.focus();
  await expect(start).toBeFocused();
  await start.fill("2001-01-01");
  await page.getByLabel("End (UTC exclusive)").fill("2001-02-01");
  await button(page, "Apply").click();
  await expect(page).toHaveURL(/start=2001-01-01&end=2001-02-01/);
  await expect(page.getByRole("heading", { name: "No entries in this period" })).toBeVisible();
  await page.reload();
  await expect(start).toHaveValue("2001-01-01");
  const csv = page.getByRole("link", { name: "Download CSV" });
  await expect(csv).toBeVisible();
  expect(reads).toBe(3);
  const href = (await csv.getAttribute("href"))!;
  const download = page.waitForEvent("download");
  await csv.click();
  expect((await download).suggestedFilename()).toMatch(/^statement-samboro-ramen-.*2001-01-01-2001-02-01\.csv$/);
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const customer = session.grants.find((grant: { role: string }) => grant.role === "customer");
  await page.getByLabel("Active workspace").selectOption(String(customer.id));
  await button(page, "Switch workspace").click();
  await expect(csv).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Statement totals" })).toHaveCount(0);
  expect((await page.request.get(href)).status()).toBe(403);
});

test("manager recovers a failed read, and a foreign restaurant has no downloadable statement", async ({ page }) => {
  await signIn(page, "menu-manager@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await expect(page.getByRole("link", { name: "Workspace overview" })).toBeVisible();
  await page.route("**/api/v1/workspace/statements?*", route =>
    route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
  await page.goto(route);
  await button(page, "Retry").click();
  await expect(page.getByRole("heading", { name: "Statement totals" })).toBeVisible();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  }
  const foreign = "11111111-1111-4111-8111-111111111111";
  const url = new URL((await page.getByRole("link", { name: "Download CSV" }).getAttribute("href"))!, page.url());
  url.searchParams.set("restaurant_id", foreign);
  expect((await page.request.get(url.href)).status()).toBe(403);
  await page.goto(route + "?restaurant_id=" + foreign);
  await expect(page.getByRole("heading", { name: "Statement access denied" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download CSV" })).toHaveCount(0);
});

test("kitchen grant cannot retrieve a statement or download it", async ({ page }) => {
  await signIn(page, "menu-kitchen@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await expect(page.getByRole("link", { name: "Workspace overview" })).toBeVisible();
  const { grant_id } = await (await page.request.get("/api/v1/auth/session")).json();
  await page.goto(route);
  await expect(page.getByRole("heading", { name: "Statement access denied" })).toBeVisible();
  for (const format of ["json", "csv"]) {
    const denied = await page.request.get(endpoint, { params: { grant_id, format } });
    expect(denied.status()).toBe(403);
    expect(denied.headers()["content-disposition"]).toBeUndefined();
  }
});

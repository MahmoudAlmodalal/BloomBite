import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const password = process.env.BB02_PASSWORD!;
const operator = "operator@example.test";
const employee = "employee@example.test";

async function delivered(page: Page, email: string) {
  const response = await page.request.get("http://127.0.0.1:3211/mailbox", {
    params: { email },
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(200);
  return response.text();
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function signIn(page: Page, email: string, secret = password) {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await button(page, "Sign in").click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test("emailed replacement verifies only once and recovery ends a second browser session", async ({ page, browser }) => {
  const email = "register@example.test";
  await page.goto("/en/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill(password);
  await button(page, "Create account").click();
  await expect(button(page, "Resend code")).toBeEnabled();
  const original = (await delivered(page, email)).match(/\b\d{6}\b/)![0];
  await button(page, "Resend code").click();
  await expect(button(page, "Verify email")).toBeEnabled();
  const code = (await delivered(page, email)).match(/\b\d{6}\b/)![0];
  await page.getByLabel("Email code").fill(original);
  await button(page, "Verify email").click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.getByLabel("Email code").fill(code);
  await button(page, "Verify email").click();
  await expect(page.getByText("You can now sign in.")).toBeVisible();
  await page.goto("/en/otp");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Email code").fill(code);
  await button(page, "Verify email").click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await signIn(page, email);
  const second = await browser.newPage();
  await second.goto("/en/forgot-password");
  await second.getByLabel("Email", { exact: true }).fill(email);
  await button(second, "Reset password").click();
  await expect(second.getByLabel("Email code")).toBeVisible();
  const reset = (await delivered(second, email)).match(/\b\d{6}\b/)![0];
  await second.getByLabel("Email code").fill(reset);
  await second.getByLabel("New password").fill(password + "2");
  await button(second, "Set new password").click();
  await expect(second.getByText("You can now sign in.")).toBeVisible();
  await second.goto("/en/new-password");
  await second.getByLabel("Email", { exact: true }).fill(email);
  await second.getByLabel("New password").fill(password + "3");
  await second.getByLabel("Email code").fill(reset);
  await button(second, "Set new password").click();
  await expect(second.getByRole("main").getByRole("alert")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/sign-in/);
  await signIn(second, email, password + "2");
  await second.close();
});

// A test authenticator reading the enrollment key from the same UI a user sees.
function authenticator(key: string) {
  const bits = Array.from(key, c => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c)
    .toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", bytes).update(counter).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
}

test("bootstrap, second factor, invitation, workspace isolation and remote revocation", async ({ page, browser }) => {
  await signIn(page, operator);
  await button(page, "Platform").click();
  await expect(button(page, "View sessions")).toHaveCount(0);
  await button(page, "Set up authenticator").click();
  const key = await page.locator("code").innerText();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
  await page.getByText("Invite staff", { exact: true }).click();
  await page.getByLabel("Recipient email").fill(employee);
  await page.getByLabel("Restaurant ID").fill("a8265288-42e9-4c3d-8dd2-0512ba50c4bd");
  await button(page, "Send invitation").click();
  await expect(page.getByText("Invitation sent.")).toBeVisible();
  const token = (await delivered(page, employee)).trim().split("\n").at(-1)!;
  const driver = "driver@example.test";
  await page.getByLabel("Recipient email").fill(driver);
  await page.getByRole("combobox", { name: "Role" }).selectOption("driver");
  const issued = page.waitForResponse("**/staff/invite");
  await button(page, "Send invitation").click();
  expect((await issued).status()).toBe(200);
  const invite = (await delivered(page, driver)).trim().split("\n").at(-1)!;
  const newcomer = await browser.newPage();
  await newcomer.goto("/en/invite");
  await newcomer.getByLabel("Email", { exact: true }).fill("wrong@example.test");
  await newcomer.getByLabel("Password").fill(password);
  await newcomer.getByLabel("Invitation code").fill(invite);
  await button(newcomer, "Join with invitation").click();
  await expect(newcomer.getByRole("main").getByRole("alert")).toBeVisible();
  await newcomer.getByLabel("Email", { exact: true }).fill(driver);
  await button(newcomer, "Join with invitation").click();
  await expect(newcomer.getByText("You can now sign in.")).toBeVisible();
  await signIn(newcomer, driver);
  const assigned = await (await newcomer.request.get("/api/v1/auth/session")).json();
  expect(assigned.grants.map((grant: {role: string}) => grant.role)).toEqual(["driver"]);
  await newcomer.close();
  const device = await browser.newPage();
  await signIn(device, employee);
  await device.getByText("Accept invitation", { exact: true }).click();
  await device.getByLabel("Invitation code").fill(token);
  await button(device, "Join workspace").click();
  await device.getByRole("button", { name: /Restaurant · Samboro/ }).click();
  await expect(device.getByText("Members · 1")).toBeVisible();
  const { id } = await (await device.request.get("/api/v1/auth/session")).json();
  await page.getByLabel("User ID").fill(String(id));
  await button(page, "View sessions").click();
  page.on("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: /Revoke #/ }).click();
  await expect(page.getByText("Session revoked.")).toBeVisible();
  await device.reload();
  await expect(device).toHaveURL(/sign-in/);
  await signIn(device, employee);
  await button(page, "Suspend account #" + id).click();
  await expect(page.getByText("Account suspended.")).toBeVisible();
  await device.reload();
  await expect(device).toHaveURL(/sign-in/);
  await device.close();
  await button(page, "Sign out").click();
  await expect(page).toHaveURL(/sign-in/);
  await expect(page.getByText("Invite staff")).toHaveCount(0);
});

import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export async function delivered(page: Page, email: string) {
  const response = await page.request.get("http://127.0.0.1:3211/mailbox", {
    params: { email },
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(200);
  return response.text();
}

export function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

export async function signIn(page: Page, email: string, secret = process.env.BB02_PASSWORD!) {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await button(page, "Sign in").click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

// A test authenticator reading the enrollment key from the same UI a user sees.
export function authenticator(key: string, time = Date.now()) {
  const bits = Array.from(key, c => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c)
    .toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30000)));
  const hash = createHmac("sha1", bytes).update(counter).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
}

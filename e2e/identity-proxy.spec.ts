import { expect, test } from "@playwright/test";
import { signIn } from "./identity-helpers";

test("session reads use the private web proxy and writes require CSRF", async ({ page }) => {
  const auth = "/api/v1/auth/";
  const request = page.request;
  const anonymous = await request.get(auth + "session");
  expect(anonymous.status()).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });
  expect(anonymous.headers()["cache-control"]).toContain("no-store");

  const session = page.waitForResponse(response =>
    response.url().endsWith(auth + "session") && response.ok()
  );
  await signIn(page, process.env.BB02_EMAIL!);
  const response = await session;
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect((await response.json()).email).toBe(process.env.BB02_EMAIL);
  expect((await page.context().cookies()).some(c => c.name === "bb_session" && c.httpOnly)).toBe(true);

  expect((await request.post(auth + "logout")).status()).toBe(403);
  expect((await request.get(auth + "session")).status()).toBe(200);
  expect((await request.post(auth + "native-login")).status()).toBe(404);
  expect((await request.delete(auth + "session")).status()).toBe(404);
  expect((await request.post(auth + "session")).status()).toBe(405);
  const csrf = await request.get(auth + "csrf");
  const headers = { "X-CSRFToken": (await csrf.json()).csrfToken };
  expect((await request.post(auth + "logout", { headers })).status()).toBe(200);
  expect((await request.get(auth + "session")).status()).toBe(401);
});

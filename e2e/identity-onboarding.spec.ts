import { expect, test, type Page, type Request } from "@playwright/test";
import { authenticator, button, delivered, signIn } from "./identity-helpers";

const consolePath = "/api/v1/staff/console";
const slug = "almond-house";
const ownerEmail = "owner@example.test";

async function openConsole(admin: Page) {
  await signIn(admin, "onboarding@example.test");
  await button(admin, "Platform").click();
  await button(admin, "Set up authenticator").click();
  const key = await admin.locator("code").innerText();
  await admin.getByLabel("Authenticator code").fill(authenticator(key));
  await button(admin, "Verify and enter").click();
  const consoleResponse = admin.waitForResponse("**" + consolePath);
  await admin.getByRole("link", { name: "Staff console" }).click();
  await expect(admin).toHaveURL(consolePath);
  const headers = (await consoleResponse).headers();
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
}

for (const [role, label] of [["kitchen", "المطبخ"], ["manager", "مدير"]]) {
  test(`the owner invites and removes a ${role} member with limited access`, async ({ page: owner, browser }) => {
    const email = role + "@example.test";
    await signIn(owner, "other-owner@example.test");
    await button(owner, "Restaurant · Other").click();
    await owner.getByLabel("Team email").fill(email);
    await owner.getByLabel("Team role").selectOption(role);
    await button(owner, "Send invitation").click();
    await expect(owner.getByText("Invitation sent.")).toBeVisible();
    const employee = await browser.newPage();
    try {
      await join(employee, email);
      await expect(employee.getByText(label, { exact: true })).toBeVisible();
      if (role === "manager") await expect(employee.getByText("مسودة", { exact: true })).toBeVisible();
      await expect(employee.getByRole("form", { name: "ملف المطعم" })).toHaveCount(0);
      await expect(employee.getByRole("link", { name: "لوحة الموظفين" })).toHaveCount(0);
      expect((await employee.request.get(consolePath)).status()).toBe(403);
      await owner.reload();
      owner.once("dialog", dialog => dialog.accept());
      const member = owner.getByRole("listitem").filter({ hasText: email });
      await member.getByRole("button", { name: "Remove" }).click();
      await expect(owner.getByText("Team member removed.")).toBeVisible();
      await employee.reload();
      await expect(employee).toHaveURL(/sign-in/);
    } finally {
      await employee.close();
    }
  });
}

async function join(invitee: Page, email: string) {
  const token = (await delivered(invitee, email)).trim().split("\n").at(-1)!;
  await invitee.goto("/en/invite");
  await invitee.getByLabel("Email", { exact: true }).fill(email);
  await invitee.getByLabel("Password").fill(process.env.BB02_PASSWORD!);
  await invitee.getByLabel("Invitation code").fill(token);
  await button(invitee, "Join with invitation").click();
  await expect(invitee.getByText("You can now sign in.")).toBeVisible();
  await signIn(invitee, email);
  await invitee.getByRole("button", { name: /مطعم ·/ }).click();
}

async function publicListing(guest: Page, id: string, name?: string) {
  const list = await guest.request.get("http://127.0.0.1:3211/api/v1/restaurants");
  expect(list.status()).toBe(200);
  const matching = (await list.json()).items.filter((item: { slug: string }) => item.slug === slug);
  await guest.goto("/en/restaurants/" + slug);
  if (name) {
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({ id, name: { en: name } });
    expect(matching[0]).not.toHaveProperty("email");
    expect(matching[0]).not.toHaveProperty("phone");
    await expect(guest.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  } else {
    expect(matching).toEqual([]);
    await expect(guest.getByRole("alert").filter({ hasText: "This restaurant is unavailable." })).toBeVisible();
  }
}

async function decide(admin: Page, action: string, reason?: string) {
  const form = admin.locator(`form:has(button[value="${action}"])`);
  await expect(form).toBeVisible();
  if (reason) await form.locator('[name="reason"]').fill(reason);
  await form.locator(`button[value="${action}"]`).click();
  await expect(admin.getByRole("status")).toContainText("Changes saved.");
}

test("the platform reviews an Arabic mobile owner's revisions and controls discovery", async ({ page: admin, browser, request }) => {
  test.setTimeout(120_000);
  await openConsole(admin);
  await admin.getByLabel("Restaurant slug").fill(slug);
  await button(admin, "Create draft").click();
  const id = await admin.locator('[name="restaurant_id"]').first().inputValue();
  if (!process.env.E2E_DEV) {
    await test.step("roll the saved draft forward and back without submitting it again", async () => {
      const dashboard = "/admin/restaurants";
      const query = "?restaurant_id=" + id;
      const revision = admin.locator('[name="revision"]').first();
      const initialRevision = Number(await revision.inputValue());
      const methods: string[] = [];
      const recordNavigation = (req: Request) => {
        if (req.isNavigationRequest()) methods.push(req.method());
      };
      admin.on("request", recordNavigation);
      for (const [origin, from, to] of [
        ["http://127.0.0.1:3212", consolePath, dashboard],
        ["http://127.0.0.1:3210", dashboard, consolePath],
      ]) {
        const response = await admin.goto(origin + from + query + "&token=discard");
        await expect(admin).toHaveURL(origin + to + query);
        expect(response?.request().redirectedFrom()?.method()).toBe("GET");
        expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
        await expect(admin.locator("bdi").filter({ hasText: "/" + slug })).toBeVisible();
        await expect(admin.locator('[name="restaurant_id"]').first()).toHaveValue(id);
        expect((await request.get(origin + from + query)).status()).toBe(401);
        if (to === dashboard) {
          await admin.getByLabel("English name").fill("Almond House Draft");
          await decide(admin, "save");
        }
      }
      admin.off("request", recordNavigation);
      expect(methods).toEqual(["GET", "GET", "POST", "GET", "GET"]);
      await expect(admin.getByLabel("English name")).toHaveValue("Almond House Draft");
      await expect(revision).toHaveValue(String(initialRevision + 1));
    });
  }
  await admin.getByLabel("Owner email").fill(ownerEmail);
  await button(admin, "Invite owner").click();
  await expect(admin.getByRole("status")).toContainText("Invitation sent.");

  const owner = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const guest = await browser.newPage();
  try {
    await publicListing(guest, id);
    await join(owner, ownerEmail);
    await expect(owner.getByRole("main")).toHaveAttribute("dir", "rtl");
    const profile = owner.getByRole("form", { name: "ملف المطعم" });
    const name = "Almond House";
    const fields = {
      name_ar: "بيت اللوز", name_en: name, description_ar: "حلويات", description_en: "Desserts",
      email: "contact@example.test", phone: "+97055555555",
    };
    for (const [key, value] of Object.entries(fields)) {
      await profile.locator(`[name="${key}"]`).fill(value);
    }
    await button(owner, "حفظ المسودة").click();
    await expect(owner.getByText("تم حفظ المسودة.")).toBeVisible();
    await owner.reload();
    await expect(profile.locator('[name="name_en"]')).toHaveValue(name);
    const submit = async () => {
      await button(owner, "إرسال للمراجعة").click();
      await expect(owner.getByText("قيد المراجعة", { exact: true })).toBeVisible();
      await admin.goto(consolePath);
      await admin.getByRole("link", { name: new RegExp(slug) }).click();
    };
    await submit();
    await publicListing(guest, id);
    const reason = "Please correct the English description";
    await decide(admin, "return", reason);
    await owner.reload();
    await expect(owner.getByText(reason)).toBeVisible();
    await expect(profile.locator('[name="phone"]')).toHaveValue(fields.phone);
    await profile.locator('[name="description_en"]').fill("Freshly baked desserts");
    await submit();
    await decide(admin, "approve", "Profile verified");
    await publicListing(guest, id);
    await decide(admin, "publish");
    await publicListing(guest, id, name);

    await owner.reload();
    const renamed = "Almond House Bakery";
    await profile.locator('[name="name_en"]').fill(renamed);
    await button(owner, "حفظ المسودة").click();
    await expect(owner.getByText("تم حفظ المسودة.")).toBeVisible();
    await submit();
    await publicListing(guest, id, name);
    await decide(admin, "approve", "Name change verified");
    await publicListing(guest, id, name);
    await decide(admin, "publish");
    await publicListing(guest, id, renamed);
    await decide(admin, "suspend", "Kitchen repair");
    await publicListing(guest, id);
    await decide(admin, "restore", "Repair completed");
    await publicListing(guest, id, renamed);
    await decide(admin, "unpublish", "Owner requested privacy");
    await publicListing(guest, id);
  } finally {
    await owner.close();
    await guest.close();
  }
});

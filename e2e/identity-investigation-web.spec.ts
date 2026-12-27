import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { placeOrder, prepareOrder, receiptId } from "./order-helpers";

const investigator = "escalations-agent@example.test";

async function submit(agent: Page, label: string) {
  agent.once("dialog", dialog => dialog.accept());
  const write = agent.waitForResponse(response =>
    response.request().method() === "POST" &&
    response.url().endsWith("/api/v1/staff/support/cases/action"),
  );
  const reload = agent.waitForEvent("load");
  await button(agent, label).click();
  const response = await write;
  expect(response.ok(), `${label} failed with ${response.status()}`).toBe(true);
  await reload;
}

test("a dashboard investigation preserves actor history and keeps staff notes out of customer updates", async ({
  page, browser,
}) => {
  test.setTimeout(120_000);
  await prepareOrder(page);
  await placeOrder(page);
  await page.goto("/en/help?order=" + receiptId(page));
  await page.getByLabel("Issue topic").selectOption("missing_item");
  await page.getByLabel("Private message").fill("The second bowl was missing.");
  await button(page, "Open support case").click();
  await expect(page).toHaveURL(/\/en\/help\?case=SC-[A-F0-9]{8}$/);
  const reference = new URL(page.url()).searchParams.get("case")!;
  const queue = "/admin/support?q=" + reference;
  const note = "Internal kitchen log 149";
  const reason = "Private dispatch review 149";
  const reply = "We are checking with the restaurant.";
  const outcome = "The restaurant confirmed the missing item.";
  const agent = await browser.newPage();
  try {
    await agent.goto("/en/sign-in?returnTo=" + encodeURIComponent(queue));
    await agent.getByLabel("Email", { exact: true }).fill(investigator);
    await agent.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
    await button(agent, "Sign in").click();
    await button(agent, "Set up authenticator").click();
    await agent.getByLabel("Authenticator code").fill(authenticator(await agent.locator("code").innerText()));
    await button(agent, "Verify and enter").click();
    const row = agent.getByRole("row").filter({ hasText: reference });
    await expect(row).toContainText("Open");
    await row.getByRole("link", { name: reference }).click();

    const action = agent.getByLabel("Case action");
    await action.selectOption("assign");
    await submit(agent, "Assign");
    await action.selectOption("investigate");
    await submit(agent, "Start investigation");
    await action.selectOption("note");
    await agent.getByRole("textbox", { name: "Internal note", exact: true }).fill(note);
    await submit(agent, "Internal note");
    await action.selectOption("reply");
    await agent.getByRole("textbox", { name: "Reply to customer" }).fill(reply);
    await agent.getByLabel("Next status").selectOption("investigating");
    await submit(agent, "Reply to customer");
    await action.selectOption("escalate");
    await agent.getByLabel("Escalate to").selectOption("operations");
    await agent.getByRole("textbox", { name: "Reason", exact: true }).fill(reason);
    await submit(agent, "Escalate");
    await action.selectOption("resolve");
    await agent.getByLabel("Outcome").selectOption("order_issue_confirmed");
    await agent.getByLabel("Resolution summary").fill(outcome);
    await submit(agent, "Resolve case");
    await agent.reload();

    const audit = agent.getByRole("region", { name: "Audit timeline" });
    await expect(audit.locator("strong")).toHaveText([
      "Case opened", "Assigned", "Investigation started", "Internal note", "Public reply", "Escalated", "Resolved",
    ]);
    await expect(audit.getByText(investigator, { exact: true })).toHaveCount(6);
    const times = await audit.locator("time").evaluateAll(nodes =>
      nodes.map(node => Date.parse(node.getAttribute("datetime") ?? "")),
    );
    expect(times).toHaveLength(7);
    expect(times.every(Number.isFinite)).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    await expect(agent.getByRole("region", { name: "Internal notes (staff only)" })).toContainText(note);
    await expect(audit).toContainText(reason);
    await expect(agent.getByText(outcome, { exact: true })).toBeVisible();
    await agent.goto(queue + "&status=resolved");
    await expect(row).toContainText("Resolved");

    await page.goto("/en/inbox");
    const notification = page.getByRole("article").filter({ hasText: reference }).first();
    await expect(notification).toBeVisible();
    const customer = page.getByRole("main");
    for (const secret of [investigator, note, reason]) await expect(customer).not.toContainText(secret);
    const detail = page.waitForResponse(response =>
      response.url().endsWith("/account/support/cases?reference=" + reference) && response.ok(),
    );
    await notification.getByRole("link", { name: "View case" }).click();
    const body = await (await detail).text();
    await expect(customer).toContainText(reply);
    await expect(customer).toContainText(outcome);
    for (const secret of [investigator, note, reason]) {
      expect(body).not.toContain(secret);
      await expect(customer).not.toContainText(secret);
    }
  } finally {
    await agent.close();
  }
});

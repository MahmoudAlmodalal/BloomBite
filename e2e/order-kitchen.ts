import { expect, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

const QUOTE_KITCHEN_EMAIL = "quote-kitchen@example.test";

export function kitchenQueue(page: Page) {
  return page.getByRole("region", { name: "Kitchen queue" });
}

export function kitchenOrderCard(page: Page, reference: string) {
  return kitchenQueue(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(reference, { exact: true }) });
}

export async function openKitchen(page: Page): Promise<void> {
  await signIn(page, QUOTE_KITCHEN_EMAIL);
  const queue = kitchenQueue(page);
  const workspaceButton = button(page, "Restaurant · Quote Cafe");
  await expect(queue.or(workspaceButton)).toBeVisible();
  if (!(await queue.isVisible())) {
    await workspaceButton.click();
    await expect(queue).toBeVisible();
  }
}

export async function acceptOrder(page: Page, reference: string): Promise<void> {
  const card = kitchenOrderCard(page, reference);
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(card).toContainText("Accepted");
  await expect(card.getByRole("button", { name: "Start preparing", exact: true })).toBeVisible();
}

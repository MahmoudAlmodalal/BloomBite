import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import { api, RequestError } from "./api";

export type KitchenAlert = components["schemas"]["KitchenAlert"];
export type KitchenAlertLocale = components["schemas"]["KitchenAlertLocale"];
export type KitchenOpenAlertResponse = components["schemas"]["KitchenOpenAlertResponse"];
export type KitchenOrder = components["schemas"]["KitchenOrder"];
export type KitchenOrderStatus = components["schemas"]["KitchenOrderStatus"];
export type KitchenQueueScope = components["schemas"]["KitchenQueueScope"];

export type KitchenOrderMutation =
  | { action: "accept"; prep_time_minutes: number; pickup_address?: string }
  | { action: "decline"; reason: string }
  | { action: "stage"; status: "preparing" | "ready" };

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (!result.response.ok) {
    const details =
      result.error && typeof result.error === "object"
        ? (result.error as Record<string, unknown>)
        : undefined;
    const code = typeof details?.error === "string" ? details.error : "failed";
    throw new RequestError(result.response.status, code, details);
  }
  if (result.data === undefined) throw new Error("Unexpected response");
  return result.data;
}

async function readCsrfToken(): Promise<string> {
  const { csrfToken } = await api<{ csrfToken: string }>("auth/csrf");
  if (typeof csrfToken !== "string" || !csrfToken) {
    throw new Error("Unexpected response");
  }
  return csrfToken;
}

export async function listKitchenOrders(
  grantId: number,
  scope: KitchenQueueScope,
  userId: number,
): Promise<KitchenOrder[]> {
  const data = unwrap(
    await client.GET("/workspace/orders", {
      params: {
        query: { grant_id: grantId, scope },
        header: { "X-Identity-ID": userId },
      },
    }),
  );
  return data.orders;
}

export async function listKitchenAlerts(
  grantId: number,
  locale: KitchenAlertLocale,
  userId: number,
): Promise<KitchenAlert[]> {
  const data = unwrap(
    await client.GET("/workspace/alerts", {
      params: {
        query: { grant_id: grantId, locale },
        header: { "X-Identity-ID": userId },
      },
    }),
  );
  return data.alerts;
}

export async function openKitchenAlert(
  grantId: number,
  orderId: string,
  locale: KitchenAlertLocale,
  userId: number,
): Promise<KitchenOpenAlertResponse> {
  return unwrap(
    await client.GET("/workspace/alerts/open", {
      params: {
        query: { grant_id: grantId, order_id: orderId, locale },
        header: { "X-Identity-ID": userId },
      },
    }),
  );
}

export async function acceptKitchenOrder(
  orderId: string,
  grantId: number,
  prepTimeMinutes: number,
  pickupAddress: string | undefined,
  userId: number,
): Promise<KitchenOrder> {
  const csrfToken = await readCsrfToken();
  return unwrap(
    await client.POST("/workspace/orders/{order_id}/accept", {
      params: {
        path: { order_id: orderId },
        header: { "X-Identity-ID": userId, "X-CSRFToken": csrfToken },
      },
      body: {
        grant_id: grantId,
        prep_time_minutes: prepTimeMinutes,
        ...(pickupAddress !== undefined ? { pickup_address: pickupAddress } : {}),
      },
    }),
  );
}

export async function declineKitchenOrder(
  orderId: string,
  grantId: number,
  reason: string,
  userId: number,
): Promise<KitchenOrder> {
  const csrfToken = await readCsrfToken();
  return unwrap(
    await client.POST("/workspace/orders/{order_id}/decline", {
      params: {
        path: { order_id: orderId },
        header: { "X-Identity-ID": userId, "X-CSRFToken": csrfToken },
      },
      body: { grant_id: grantId, reason },
    }),
  );
}

export async function advanceKitchenOrderStage(
  orderId: string,
  grantId: number,
  status: "preparing" | "ready",
  userId: number,
): Promise<KitchenOrder> {
  const csrfToken = await readCsrfToken();
  return unwrap(
    await client.POST("/workspace/orders/{order_id}/stage", {
      params: {
        path: { order_id: orderId },
        header: { "X-Identity-ID": userId, "X-CSRFToken": csrfToken },
      },
      body: { grant_id: grantId, status },
    }),
  );
}

export function mutateKitchenOrder(
  orderId: string,
  grantId: number,
  mutation: KitchenOrderMutation,
  userId: number,
): Promise<KitchenOrder> {
  switch (mutation.action) {
    case "accept":
      return acceptKitchenOrder(
        orderId,
        grantId,
        mutation.prep_time_minutes,
        mutation.pickup_address,
        userId,
      );
    case "decline":
      return declineKitchenOrder(orderId, grantId, mutation.reason, userId);
    case "stage":
      return advanceKitchenOrderStage(orderId, grantId, mutation.status, userId);
  }
}

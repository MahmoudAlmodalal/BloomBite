import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice, RequestError, sessionChannel } from "@/components/identity/api";

export type DashboardSession = components["schemas"]["Session"];
export type DashboardGrant = components["schemas"]["Grant"];
export type AdminOverview = components["schemas"]["AdminOverview"];
export type AdminCapabilities = components["schemas"]["AdminCapabilities"];
export type AdminSection = components["schemas"]["AdminSection"];
export type StaffRestaurantState = components["schemas"]["StaffRestaurantState"];
export type StaffRestaurantQueueItem = components["schemas"]["StaffRestaurantQueueItem"];
export type StaffRestaurantQueue = components["schemas"]["StaffRestaurantQueue"];
export type StaffRestaurantDetail = components["schemas"]["StaffRestaurantDetail"];
export type StaffRestaurantWarning = components["schemas"]["StaffRestaurantWarning"];
export type StaffRestaurantOwner = components["schemas"]["StaffRestaurantOwner"];
export type DashboardWorkspaceScope = DashboardGrant & { member_count?: number };

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

export { RequestError };
export {
  ADMIN_OVERVIEW_READ_KEY,
  DASHBOARD_SESSION_READ_KEY,
  QUEUE_DEFAULT_PAGE_SIZE,
  QUEUE_MAX_PAGE,
  QUEUE_MAX_PAGE_SIZE,
  buildIdentityScopeKey,
  buildRestaurantDetailReadKey,
  buildRestaurantsReadKey,
  createInFlightReadCoordinator,
  type InFlightReadCoordinator,
} from "./reads";

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

export async function readDashboardSession(signal?: AbortSignal): Promise<DashboardSession> {
  const { data, error, response } = await client.GET("/auth/session", { signal });
  if (!response.ok) {
    const details = error && typeof error === "object" ? error : undefined;
    throw new RequestError(response.status, errorCodeFromBody(details), details);
  }
  if (!data) throw new Error("Unexpected response");
  return data;
}

export async function readAdminOverview(
  userId: number,
  signal?: AbortSignal,
): Promise<AdminOverview> {
  const { data, error, response } = await client.GET("/staff/overview", {
    headers: { "X-Identity-ID": String(userId) },
    signal,
  });
  if (!response.ok) {
    const details = error && typeof error === "object" ? error : undefined;
    throw new RequestError(response.status, errorCodeFromBody(details), details);
  }
  if (!data) throw new Error("Unexpected response");
  return data;
}

export async function readStaffRestaurants(
  query: { state?: string; slug?: string; page?: string; page_size?: string },
  userId: number,
  signal?: AbortSignal,
): Promise<StaffRestaurantQueue> {
  const params: Record<string, string> = {};
  if (query.state) params.state = query.state;
  if (query.slug) params.slug = query.slug;
  if (query.page) params.page = query.page;
  if (query.page_size) params.page_size = query.page_size;

  const { data, error, response } = await client.GET("/staff/restaurants", {
    params: {
      query: params as paths["/staff/restaurants"]["get"]["parameters"]["query"],
    },
    headers: { "X-Identity-ID": String(userId) },
    signal,
  });
  if (!response.ok) {
    const details = error && typeof error === "object" ? error : undefined;
    throw new RequestError(response.status, errorCodeFromBody(details), details);
  }
  if (!data) throw new Error("Unexpected response");
  return data;
}

export async function readStaffRestaurant(
  restaurantId: string,
  userId: number,
  signal?: AbortSignal,
): Promise<StaffRestaurantDetail> {
  const { data, error, response } = await client.GET("/staff/restaurants/{restaurant_id}", {
    params: { path: { restaurant_id: restaurantId } },
    headers: { "X-Identity-ID": String(userId) },
    signal,
  });
  if (!response.ok) {
    const details = error && typeof error === "object" ? error : undefined;
    throw new RequestError(response.status, errorCodeFromBody(details), details);
  }
  if (!data) throw new Error("Unexpected response");
  return data;
}

async function fetchJson<T>(
  path: string,
  init: {
    method?: "GET" | "POST";
    userId?: number;
    body?: Record<string, unknown>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const headers = new Headers();
  if (init.userId !== undefined) {
    headers.set("X-Identity-ID", String(init.userId));
  }
  let body: string | undefined;
  if (method === "POST") {
    const csrfResponse = await fetch("/api/v1/auth/csrf", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: init.signal,
    });
    if (!csrfResponse.ok) {
      throw new RequestError(csrfResponse.status, "csrf_failed");
    }
    const csrfData = (await csrfResponse.json()) as { csrfToken?: string };
    if (!csrfData.csrfToken) {
      throw new RequestError(500, "csrf_failed");
    }
    headers.set("X-CSRFToken", csrfData.csrfToken);
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.body ?? {});
  }
  const response = await fetch(`/api/v1/${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers,
    body,
    signal: init.signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new RequestError(response.status, errorCodeFromBody(payload), payload ?? undefined);
  }
  if (!payload) throw new Error("Unexpected response");
  return payload as T;
}

export function readDashboardWorkspace(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<DashboardWorkspaceScope> {
  return fetchJson<DashboardWorkspaceScope>(
    `workspace?grant_id=${encodeURIComponent(String(grantId))}`,
    { method: "GET", userId, signal },
  );
}

export function selectDashboardWorkspace(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<DashboardSession> {
  return fetchJson<DashboardSession>("workspace/select", {
    method: "POST",
    userId,
    body: { grant_id: grantId },
    signal,
  });
}

export function enrollDashboardMfa(
  userId: number,
  signal?: AbortSignal,
): Promise<{ secret: string }> {
  return fetchJson<{ secret: string }>("auth/mfa/enroll", {
    method: "POST",
    userId,
    body: {},
    signal,
  });
}

export function verifyDashboardMfa(
  code: string,
  userId: number,
  signal?: AbortSignal,
): Promise<DashboardSession> {
  return fetchJson<DashboardSession>("auth/mfa/verify", {
    method: "POST",
    userId,
    body: { code },
    signal,
  });
}

export function logoutDashboardSession(
  userId: number,
  signal?: AbortSignal,
): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>("auth/logout", {
    method: "POST",
    userId,
    body: {},
    signal,
  });
}

export function broadcastWorkspaceSwitch(): void {
  clearDevice();
  try {
    const stamp = String(Date.now());
    localStorage.setItem(sessionChannel, stamp);
    sessionStorage.setItem(sessionChannel, stamp);
  } catch {
    /* Storage disabled. */
  }
}

export type MemberRole = "owner" | "manager" | "kitchen";

export type Grant = {
  id: number;
  role: "customer" | "restaurant" | "driver" | "platform";
  restaurant_name: string | null;
  restaurant_id: string | null;
  can_manage: boolean;
  member_role: MemberRole | "";
  operations: boolean;
  support: boolean;
  finance: boolean;
  cashier: boolean;
  provider_reconcile: boolean;
  settlement_prepare: boolean;
  settlement_review: boolean;
  payout_record: boolean;
  payout_reconcile: boolean;
};

export type Session = {
  id: number;
  email: string;
  name: string;
  phone: string;
  has_photo: boolean;
  language: "en" | "ar";
  theme: "light" | "dark";
  grant_id: number | null;
  grants: Grant[];
  mfa_verified: boolean;
};

export function appRoot(language: Session["language"], theme: Session["theme"]) {
  if (theme === "dark") return "/" + language + "/dark";
  return language === "en" ? "/en" : "";
}

export class RequestError extends Error {
  constructor(readonly status: number, code: string, readonly data?: Record<string, unknown>) {
    super(code);
  }
}

async function request(path: string, data?: FormData | object, userId?: number, method = data ? "POST" : "GET") {
  const headers = new Headers();
  if (userId) headers.set("X-Identity-ID", String(userId));
  let body;
  if (method !== "GET") {
    const { csrfToken } = await api<{ csrfToken: string }>("auth/csrf");
    headers.set("X-CSRFToken", csrfToken);
    if (data instanceof FormData) body = data;
    else if (data) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(data);
    }
  }
  const response = await fetch("/api/v1/" + path, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers,
    body,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new RequestError(response.status, result?.error ?? "failed", result ?? undefined);
  }
  return response;
}

export function removePaymentMethod(id: string, userId: number) {
  return request(`account/payment-methods/${encodeURIComponent(id)}`, undefined, userId, "DELETE");
}

export async function profilePhoto(userId: number) {
  return (await request("account/photo", undefined, userId)).blob();
}

export async function api<T = void>(path: string, data?: FormData | object, userId?: number): Promise<T> {
  const result = await (await request(path, data, userId)).json();
  if (!result) throw new Error("Unexpected response");
  return result;
}

const signedIn = "bloombite-authenticated";

export function markAuthenticated() {
  try { sessionStorage.setItem(signedIn, "1"); } catch { /* Storage disabled. */ }
}

export const serverCartResetEvent = "bloombite-server-cart-reset";

export function clearDevice(keepGuestCart = false, keepDemoCart = keepGuestCart) {
  try {
    const guest = keepGuestCart && !sessionStorage.getItem(signedIn);
    const demo = keepDemoCart && !sessionStorage.getItem(signedIn);
    sessionStorage.removeItem(signedIn);
    sessionStorage.removeItem("bloombite-guest-import-id");
    for (const key of Object.keys(sessionStorage)) {
      if (demo && key.startsWith("bloombite-demo-cart")) continue;
      if (guest && key === "bloombite-guest-cart") continue;
      if (
        /^bloombite-demo-(cart|receipt)/.test(key) ||
        /^bloombite-order-(key|receipt):/.test(key) ||
        key === "bloombite-guest-cart"
      ) {
        sessionStorage.removeItem(key);
      }
    }
  } catch { /* Storage may be disabled. */ }
  try {
    window.dispatchEvent(new Event(serverCartResetEvent));
  } catch { /* Non-browser environment. */ }
}

export const sessionChannel = "bloombite-session";
export function replaceSession(url: string, resumeCheckout = false, keepGuestCart = resumeCheckout) {
  clearDevice(keepGuestCart, resumeCheckout);
  if (keepGuestCart) markAuthenticated();
  if (resumeCheckout) {
    // The demo stores separate carts for light and localized dark previews.
    const key = (path: string) => "bloombite-demo-cart" +
      (path.startsWith("/en/dark/") ? "-en-dark" : path.startsWith("/ar/dark/") ? "-ar-dark" : "");
    try {
      const items = sessionStorage.getItem(key(location.pathname));
      if (items) sessionStorage.setItem(key(url), items);
    } catch { /* Storage disabled. */ }
  }
  // Storage events are delivered only to other tabs. No identity data is persisted.
  try {
    const stamp = String(Date.now());
    localStorage.setItem(sessionChannel, stamp);
    sessionStorage.setItem(sessionChannel, stamp);
  } catch { /* Storage disabled. */ }
  // Discard the previous React tree and in-memory stores.
  window.location.replace(url);
}

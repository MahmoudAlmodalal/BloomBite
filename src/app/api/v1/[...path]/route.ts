import type { NextRequest } from "next/server";

const orderId = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const savedMethod = new RegExp(`^/api/v1/account/payment-methods/${orderId}$`);
const staffRestaurantDetail = new RegExp(`^/api/v1/staff/restaurants/${orderId}$`);
const restaurantTarget = new RegExp(`^/admin/restaurants(?:/${orderId})?$`);
const hostedAttempt = new RegExp(`^/api/v1/payments/simulator/${orderId}$`);

const consolePages: Record<string, [string, string[]]> = {
  promotions: ["/admin/promotions", ["campaign_id", "status", "page"]],
  banners: ["/admin/banners", []],
  drivers: ["/admin/drivers", ["fleet"]],
  delivery: ["/admin/delivery", ["restaurant_id"]],
  dispatch: ["/admin/delivery", []],
  payments: ["/admin/payments", ["reference", "page"]],
  refunds: ["/admin/refunds", ["reference", "page"]],
  "cash-reimbursements": ["/admin/cash-reimbursements", ["page"]],
  "support-refunds": ["/admin/support/refunds", ["reference", "page", "status", "order", "claim"]],
  "finance-refunds": ["/admin/support/finance-refunds", ["reference", "page", "status", "order", "claim"]],
  ledger: ["/admin/finance/ledger", ["reference", "restaurant_id", "order_id", "currency", "kind", "page"]],
  "finance-history": ["/admin/finance/history", ["order"]],
  terms: ["/admin/finance/terms", ["restaurant_id", "currency", "status", "at", "reference"]],
  adjustments: ["/admin/finance/adjustments", ["start", "end", "currency", "reference", "restaurant_id", "order_id", "kind", "page"]],
  handovers: ["/admin/finance/reconcile/handovers", ["start", "end", "currency", "driver_id", "reference", "page"]],
  provider: ["/admin/finance/reconcile/provider", ["start", "end", "currency", "status", "record_type", "reference", "report_id", "page"]],
  batches: ["/admin/finance/settlements/batches", ["start", "end", "currency", "beneficiary_type", "beneficiary_id", "status", "batch_id", "page"]],
  payouts: ["/admin/finance/settlements/payouts", ["page"]],
  performance: ["/admin/finance/reports", ["start", "end", "currency", "reference", "restaurant_id", "order_id"]],
};

const extraPages: Record<string, [string, string[]]> = {
  "/api/v1/workspace/statements": ["/workspace/statements", ["start", "end", "currency", "order_id", "reference", "page"]],
  "/api/v1/workspace/promotions/dashboard": ["/workspace/promotions", ["campaign_id", "status", "page"]],
  "/api/v1/workspace/promotions/monitor": ["/workspace/promotions", ["view", "campaign_id"]],
  "/api/v1/staff/console/promotions/usage": ["/admin/promotions", ["view", "campaign_id"]],
};

function allowedConsoleRedirect(source: string, location: string) {
  if (hostedAttempt.test(source)) {
    const [path, query] = location.split("?");
    const params = new URLSearchParams(query);
    return path === source.slice("/api/v1".length) && !location.includes("#") &&
      location.split("?").length <= 2 && [...params].every(([key, value]) =>
        params.getAll(key).length === 1 && (
          (key === "lang" && ["ar", "en"].includes(value)) ||
          (key === "theme" && ["light", "dark"].includes(value))
        ));
  }
  const timeline = new RegExp(`^/api/v1/staff/console/orders/(${orderId})/timeline$`).exec(source);
  if (timeline) return location === "/admin/orders?order_id=" + timeline[1];
  if (source === "/api/v1/staff/console/cases/detail") {
    return /^\/admin\/support\/detail\?reference=SC-[A-F0-9]{8}$/.test(location);
  }
  const [path, query] = location.split("?");
  const name = /^\/api\/v1\/staff\/console\/([a-z-]+)$/.exec(source)?.[1];
  const page = extraPages[source] ?? (name && Object.hasOwn(consolePages, name) ? consolePages[name] : null);
  if (page) {
    const params = new URLSearchParams(query);
    if (page[1].includes("view") && params.get("view") !== "usage") return false;
    return path === page[0] && !location.includes("#") && location.split("?").length <= 2 &&
      [...params].every(([key, value]) => page[1].includes(key) &&
        params.getAll(key).length === 1 && /^[a-z0-9_.:+-]{1,100}$/i.test(value));
  }
  const targets: Record<string, string> = {
    "/api/v1/staff/console/admin": "/admin/staff",
    "/api/v1/staff/console/audit": "/admin/audit",
    "/api/v1/staff/console/support": "/admin/customers",
    "/api/v1/staff/console/orders": "/admin/orders",
    "/api/v1/staff/console/cases": "/admin/support",
    "/api/v1/staff/console/review-reports": "/admin/reports",
  };
  const onboarding = source === "/api/v1/staff/console";
  if (onboarding ? !restaurantTarget.test(path) : targets[source] !== path) return false;
  if ((onboarding && path !== "/admin/restaurants") || path === "/admin/customers" || path === "/admin/orders") return location === path;
  const params = new URLSearchParams(query);
  return !location.includes("#") && location.split("?").length <= 2 &&
    [...params].every(([key, value]) => params.getAll(key).length === 1 && (
      (onboarding && key === "state" && /^(draft|submitted|returned|approved)$/.test(value)) ||
      (path === "/admin/reports" && key === "status" && /^(open|resolved|all)$/.test(value)) ||
      (path === "/admin/support" && key === "q" && /^SC-[A-F0-9]{8}$/i.test(value)) ||
      (path === "/admin/support" && key === "escalated" && value === "1") ||
      (path === "/admin/support" && ["status", "topic", "assignment"].includes(key)
        && /^[a-z_]{1,32}$/.test(value)) ||
      (key === "page" && /^([1-9]\d{0,3}|10000)$/.test(value))
    ));
}
const orderRoutes = [
  hostedAttempt,
  new RegExp(`^/api/v1/payments/simulator/${orderId}/session$`),
  new RegExp(`^/api/v1/account/orders/${orderId}(?:/(?:cancel|cancel-request|reorder|payment))?$`),
  new RegExp(`^/api/v1/workspace/orders/${orderId}/(?:accept|decline|stage)$`),
  new RegExp(`^/api/v1/staff/console/orders/${orderId}/timeline$`),
];

// Same-origin browser boundary. Keep Django's cookie, CSRF and grant checks
// intact without exposing native login or forwarding arbitrary proxy headers.
async function forward(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isStaffRestaurantsRead =
    pathname === "/api/v1/staff/restaurants" || staffRestaurantDetail.test(pathname);
  const namedRoute = /^\/api\/v1\/(auth|account|workspace|staff|delivery)(\/[a-z-]+)*$/.test(pathname);
  const allowed = isStaffRestaurantsRead
    ? request.method === "GET"
    : request.method === "DELETE"
      ? savedMethod.test(pathname)
      : namedRoute || orderRoutes.some(route => route.test(pathname));
  if (!allowed || pathname === "/api/v1/auth/native-login") {
    return new Response(null, { status: isStaffRestaurantsRead ? 405 : 404 });
  }

  const headers = new Headers();
  if (hostedAttempt.test(pathname)) headers.set("X-BloomBite-Proxy", "web");
  for (const key of ["accept", "content-type", "origin", "referer", "x-csrftoken", "x-identity-id"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  const cookies = ["csrftoken", "bb_session"].flatMap((key) => {
    const cookie = request.cookies.get(key);
    return cookie ? [key + "=" + encodeURIComponent(cookie.value)] : [];
  });
  if (cookies.length) headers.set("cookie", cookies.join("; "));

  const origin = process.env.IDENTITY_API_BASE_URL || "http://127.0.0.1:8000";
  const responseHeaders = new Headers({ "Cache-Control": "private, no-store" });
  try {
    // Django's WSGI server needs a known Content-Length even for multipart data.
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    if (request.method === "POST" && request.body) {
      const reader = request.body.getReader();
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 6 * 1024 * 1024) {
          await reader.cancel();
          return Response.json({ error: "too_large" }, { status: 413, headers: responseHeaders });
        }
        chunks.push(new Uint8Array(value));
      }
    }
    const result = await fetch(new URL(pathname + request.nextUrl.search, origin), {
      method: request.method,
      headers,
      body: request.method === "POST" ? new Blob(chunks) : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (result.status >= 300 && result.status < 400) {
      const location = result.headers.get("location");
      if (request.method !== "GET" || result.status !== 302 || !location ||
          !allowedConsoleRedirect(pathname, location)) {
        return Response.json({ error: "unavailable" }, { status: 503, headers: responseHeaders });
      }
      responseHeaders.set("Location", location);
      responseHeaders.set("Referrer-Policy", hostedAttempt.test(pathname) ? "no-referrer" : "same-origin");
      responseHeaders.set("Vary", "Accept, Cookie");
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      return new Response(null, { status: 302, headers: responseHeaders });
    }
    for (const cookie of result.headers.getSetCookie()) responseHeaders.append("Set-Cookie", cookie);
    responseHeaders.set("Content-Type", result.headers.get("content-type") || "application/json");
    const requestId = result.headers.get("X-Request-ID");
    if (requestId && /^[0-9a-f]{32}$/.test(requestId)) {
      responseHeaders.set("X-Request-ID", requestId);
    }
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    if (pathname.startsWith("/api/v1/staff/console") || Object.hasOwn(extraPages, pathname)) {
      for (const name of ["content-security-policy", "x-frame-options", "referrer-policy"]) {
        const value = result.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
    }
    if (
      (pathname === "/api/v1/workspace/statements" || pathname === "/api/v1/staff/ledger/export"
       || pathname === "/api/v1/staff/performance/export")
      && (result.headers.get("content-type") || "").match(/^(text\/csv|application\/json)/)
    ) {
      const disposition = result.headers.get("content-disposition");
      if (disposition) responseHeaders.set("Content-Disposition", disposition);
    }
    return new Response(result.body, { status: result.status, headers: responseHeaders });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: responseHeaders });
  }
}

export { forward as GET, forward as POST, forward as DELETE };

import type { NextRequest } from "next/server";

const orderId = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const savedMethod = new RegExp(`^/api/v1/account/payment-methods/${orderId}$`);
const staffRestaurantDetail = new RegExp(`^/api/v1/staff/restaurants/${orderId}$`);
const restaurantTarget = new RegExp(`^/admin/restaurants(?:/${orderId})?$`);

function allowedConsoleRedirect(source: string, location: string) {
  const timeline = new RegExp(`^/api/v1/staff/console/orders/(${orderId})/timeline$`).exec(source);
  if (timeline) return location === "/admin/orders?order_id=" + timeline[1];
  if (source === "/api/v1/staff/console/cases/detail") {
    return /^\/admin\/support\/detail\?reference=SC-[A-F0-9]{8}$/.test(location);
  }
  const [path, query] = location.split("?");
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
      (path === "/admin/support" && ["status", "topic", "assignment", "escalated"].includes(key)
        && /^[a-z_]{1,32}$/.test(value)) ||
      (key === "page" && /^([1-9]\d{0,3}|10000)$/.test(value))
    ));
}
const orderRoutes = [
  new RegExp(`^/api/v1/payments/simulator/${orderId}$`),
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
      responseHeaders.set("Referrer-Policy", "same-origin");
      responseHeaders.set("Vary", "Accept, Cookie");
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      return new Response(null, { status: 302, headers: responseHeaders });
    }
    for (const cookie of result.headers.getSetCookie()) responseHeaders.append("Set-Cookie", cookie);
    responseHeaders.set("Content-Type", result.headers.get("content-type") || "application/json");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    if (pathname.startsWith("/api/v1/staff/console") || pathname === "/api/v1/workspace/statements") {
      for (const name of ["content-security-policy", "x-frame-options", "referrer-policy"]) {
        const value = result.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
    }
    if (
      pathname === "/api/v1/workspace/statements"
      && (result.headers.get("content-type") || "").startsWith("text/csv")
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

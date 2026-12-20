import type { NextRequest } from "next/server";

const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const savedMethod = new RegExp(`^/api/v1/account/payment-methods/${uuid}$`);
const orderRoutes = [
  new RegExp(`^/api/v1/payments/simulator/${uuid}$`),
  new RegExp(`^/api/v1/account/orders/${uuid}(?:/(?:cancel|cancel-request|reorder|payment))?$`),
  new RegExp(`^/api/v1/workspace/orders/${uuid}/(?:accept|decline|stage)$`),
  new RegExp(`^/api/v1/staff/console/orders/${uuid}/timeline$`),
];

const restaurantConsole = "/api/v1/staff/console";
const restaurantDashboard = "/admin/restaurants";
const restaurantFilters = {
  restaurant_id: new RegExp(`^${uuid}$`, "i"),
  state: /^(draft|submitted|returned|approved)$/,
  page: /^[1-9][0-9]{0,8}$/,
};

function restaurantNavigation(url: NextRequest["nextUrl"]) {
  const target = process.env.DASHBOARD_RESTAURANTS === "next" ? restaurantDashboard : restaurantConsole;
  if (url.pathname === target) return;

  const safe = new URLSearchParams();
  for (const [key, pattern] of Object.entries(restaurantFilters)) {
    const values = url.searchParams.getAll(key);
    if (values.length === 1 && pattern.test(values[0])) safe.set(key, values[0]);
  }
  return new Response(null, {
    status: 307,
    headers: {
      Location: safe.size ? target + "?" + safe : target,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

// Same-origin browser boundary. Keep Django's cookie, CSRF and grant checks
// intact without exposing native login or forwarding arbitrary proxy headers.
async function forward(request: NextRequest) {
  let { pathname } = request.nextUrl;
  if (pathname === restaurantConsole || pathname === restaurantDashboard) {
    if (request.method === "GET" || request.method === "HEAD") {
      const redirect = restaurantNavigation(request.nextUrl);
      if (redirect) return redirect;
    }
    // Keep the Django renderer and form endpoint live during parity testing.
    pathname = restaurantConsole;
  }
  const namedRoute = /^\/api\/v1\/(auth|account|workspace|staff|delivery)(\/[a-z-]+)*$/.test(pathname);
  const allowed = request.method === "DELETE"
    ? savedMethod.test(pathname)
    : namedRoute || orderRoutes.some(route => route.test(pathname));
  if (!allowed || pathname === "/api/v1/auth/native-login") {
    return new Response(null, { status: 404 });
  }

  const headers = new Headers();
  for (const key of ["content-type", "origin", "referer", "x-csrftoken", "x-identity-id"]) {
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
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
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

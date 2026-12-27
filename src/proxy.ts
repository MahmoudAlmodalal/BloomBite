import { NextResponse, type NextRequest } from "next/server.js";

// These bookmarks once opened Figma fixtures. Keep locale and theme, but
// never copy a sample identifier, return URL or query into the live journey.
const destinations = new Map([
  ["/notifications", "/inbox"],
  ["/account/addresses/add", "/account/addresses"],
  ["/account/favorites/empty", "/account/favorites"],
  ["/account/help", "/help"],
  ["/account/payment-methods", "/account"],
  ["/account/payment-methods/add", "/account"],
  ["/cart/empty", "/cart"],
  ["/checkout/payment-failed", "/orders"],
  ["/orders/258741", "/orders"],
  ["/orders/258741/rate", "/orders"],
  ["/orders/258741/tracking", "/orders"],
  ["/orders/cancelled", "/orders"],
  ["/orders/empty", "/orders"],
  ["/product", "/search"],
  ["/search/results", "/search"],
  ["/search/no-results", "/search"],
  ["/restaurant", ""],
  ["/restaurant/about", ""],
  ["/restaurant/reviews", ""],
  ["/location", "/account/addresses"],
  ["/location/out-of-coverage", "/account/addresses"],
  ["/onboarding/restaurants", ""],
  ["/onboarding/customize", ""],
  ["/onboarding/delivery", ""],
  ["/welcome", ""],
  ["/loading", ""],
  ["/offline", ""],
]);

export function proxy(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_BB_QA_PREVIEWS === "1") return;
  let path: string;
  try {
    path = decodeURI(request.nextUrl.pathname).replace(/(?:\.segments\/.*)?\.rsc$|\/$/, "");
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const root = path.match(/^\/(?:en\/dark|ar\/dark|en)(?=\/)/)?.[0] ?? "";
  const target = destinations.get(path.slice(root.length));
  if (target === undefined) return;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  return NextResponse.redirect(new URL(root + target || "/", request.url));
}

export const config = {
  matcher: "/((?!api/|_next/|catalog-photos/|admin/|workspace/|payments/|figma/).*)",
};

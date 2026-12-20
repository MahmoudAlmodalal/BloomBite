import { type NextRequest } from "next/server";
import { getCoupons, isValidCouponLocale } from "@/lib/coupons";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("locale") ?? "en";
  if (!isValidCouponLocale(locale)) {
    return Response.json({ error: "invalid_locale" }, { status: 400, headers });
  }
  const result = await getCoupons(locale);
  if (result.status !== "ok") {
    return Response.json({ error: "coupons_unavailable" }, { status: 503, headers });
  }
  return Response.json({ coupons: result.data }, { headers });
}

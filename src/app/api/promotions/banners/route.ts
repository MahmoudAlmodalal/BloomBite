import { type NextRequest } from "next/server";
import { getBanners, isValidLocale } from "@/lib/banners";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get("locale") ?? "en";
  if (!isValidLocale(locale)) {
    return Response.json({ error: "invalid_locale" }, { status: 400, headers });
  }
  const result = await getBanners(locale);
  if (result.status !== "ok") {
    return Response.json({ error: "banners_unavailable" }, { status: 503, headers });
  }
  return Response.json({ banners: result.data }, { headers });
}

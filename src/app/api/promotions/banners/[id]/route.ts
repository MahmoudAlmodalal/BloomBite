import { type NextRequest } from "next/server";
import { getBanner, isValidLocale, parseBannerId } from "@/lib/banners";

const headers = { "Cache-Control": "no-store" };

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: rawId } = await context.params;
  const id = parseBannerId(rawId);
  if (id === null) {
    return Response.json({ error: "invalid_banner" }, { status: 400, headers });
  }
  const locale = request.nextUrl.searchParams.get("locale") ?? "en";
  if (!isValidLocale(locale)) {
    return Response.json({ error: "invalid_locale" }, { status: 400, headers });
  }
  const result = await getBanner(id, locale);
  if (result.status === "missing") {
    return Response.json({ error: "banner_not_found" }, { status: 404, headers });
  }
  if (result.status !== "ok") {
    return Response.json({ error: "banner_unavailable" }, { status: 503, headers });
  }
  return Response.json(result.data, { headers });
}

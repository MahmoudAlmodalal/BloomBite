import { type NextRequest } from "next/server";
import { fetchCategories } from "@/lib/categories";
import { validPoint, type Point } from "@/lib/discovery";

const headers = { "Cache-Control": "no-store" };
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function invalid(code: string) {
  return Response.json({ error: code }, { status: 400, headers });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const latitude = params.get("latitude");
  const longitude = params.get("longitude");
  let point: Point | undefined;
  if ((latitude === null) !== (longitude === null)) return invalid("invalid_location");
  if (latitude !== null && longitude !== null) {
    point = { latitude, longitude };
    if (!validPoint(point)) return invalid("invalid_location");
  }

  const rawSlug = params.get("slug");
  let slug: string | undefined;
  if (rawSlug !== null) {
    if (!rawSlug || rawSlug.length > 80 || !slugPattern.test(rawSlug)) {
      return invalid("invalid_slug");
    }
    slug = rawSlug;
  }

  const result = await fetchCategories(point, slug);
  if (result.status === "not_found") {
    return Response.json({ error: "category_not_found" }, { status: 404, headers });
  }
  if (result.status !== "ok") {
    return Response.json({ error: "categories_unavailable" }, { status: 503, headers });
  }
  return Response.json({ items: result.data }, { headers });
}

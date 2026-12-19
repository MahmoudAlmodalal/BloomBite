import { type NextRequest } from "next/server";
import { validPoint, type Point } from "@/lib/discovery";
import { getFeaturedDiscovery } from "@/lib/featured";

const headers = { "Cache-Control": "no-store" };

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

  let limit = 20;
  const rawLimit = params.get("limit");
  if (rawLimit !== null) {
    if (!/^[1-9][0-9]*$/.test(rawLimit) || Number(rawLimit) > 50) return invalid("invalid_limit");
    limit = Number(rawLimit);
  }

  const result = await getFeaturedDiscovery(point, limit);
  if (result.status !== "ok") {
    return Response.json({ error: "featured_unavailable" }, { status: 503, headers });
  }
  return Response.json({ items: result.data }, { headers });
}

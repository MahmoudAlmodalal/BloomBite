import { type NextRequest } from "next/server";
import {
  DISCOVERY_DEFAULT_LIMIT,
  DISCOVERY_MAX_LIMIT,
  DISCOVERY_MAX_OFFSET,
  searchDiscoveryPage,
  validPoint,
  validPrice,
  validPriceRange,
  validSort,
  type DiscoverySort,
  type Point,
} from "@/lib/discovery";

const headers = { "Cache-Control": "no-store" };

function invalid(code: string) {
  return Response.json({ error: code }, { status: 400, headers });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim().replace(/\s+/gu, " ");
  if (!query || query.length > 80) return invalid("invalid_query");

  const latitude = params.get("latitude");
  const longitude = params.get("longitude");
  let point: Point | undefined;
  if ((latitude === null) !== (longitude === null)) return invalid("invalid_location");
  if (latitude !== null && longitude !== null) {
    point = { latitude, longitude };
    if (!validPoint(point)) return invalid("invalid_location");
  }

  const rawMinPrice = params.get("min_price");
  const rawMaxPrice = params.get("max_price");
  const minPrice = rawMinPrice === null ? undefined : rawMinPrice;
  const maxPrice = rawMaxPrice === null ? undefined : rawMaxPrice;
  if (!validPrice(minPrice) || !validPrice(maxPrice) || !validPriceRange(minPrice, maxPrice)) {
    return invalid("invalid_price");
  }

  const rawSort = params.get("sort");
  let sort: DiscoverySort = "relevance";
  if (rawSort !== null) {
    if (!validSort(rawSort)) return invalid("invalid_sort");
    sort = rawSort;
  }

  let limit = DISCOVERY_DEFAULT_LIMIT;
  const rawLimit = params.get("limit");
  if (rawLimit !== null) {
    if (!/^[1-9][0-9]*$/.test(rawLimit) || Number(rawLimit) > DISCOVERY_MAX_LIMIT) {
      return invalid("invalid_limit");
    }
    limit = Number(rawLimit);
  }

  let offset = 0;
  const rawOffset = params.get("offset");
  if (rawOffset !== null) {
    if (!/^(0|[1-9][0-9]*)$/.test(rawOffset) || Number(rawOffset) > DISCOVERY_MAX_OFFSET) {
      return invalid("invalid_offset");
    }
    offset = Number(rawOffset);
  }

  const result = await searchDiscoveryPage(query, point, { minPrice, maxPrice, sort, limit, offset });
  if (result.status !== "ok") {
    return Response.json({ error: "discovery_unavailable" }, { status: 503, headers });
  }
  return Response.json(result.data, { headers });
}

import { decodeDiscovery, validPoint, type DiscoveryItem, type Point } from "./discovery";

type Result<T> = { status: "ok"; data: T } | { status: "failed" };
const failed = { status: "failed" } as const;

export function parsePreview(value: string | string[] | undefined): boolean {
  return value === "1";
}

export function parsePoint(
  latitude: string | string[] | undefined,
  longitude: string | string[] | undefined,
): Point | undefined {
  if (typeof latitude !== "string" || typeof longitude !== "string") return undefined;
  const point = { latitude, longitude };
  return validPoint(point) ? point : undefined;
}

export async function getFeaturedDiscovery(
  point?: Point,
  limit = 20,
): Promise<Result<DiscoveryItem[]>> {
  if (!validPoint(point) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    return failed;
  }
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;
  try {
    const url = new URL("/api/v1/discovery/featured", origin);
    if (point) {
      url.searchParams.set("latitude", point.latitude);
      url.searchParams.set("longitude", point.longitude);
    }
    url.searchParams.set("limit", String(limit));
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return failed;
    }
    if (response.status !== 200) return failed;
    const items = decodeDiscovery(await response.json());
    return items === null ? failed : { status: "ok", data: items };
  } catch {
    return failed;
  }
}

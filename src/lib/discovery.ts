type Localized = { ar: string; en: string };

export type DiscoveryRestaurant = {
  type: "restaurant";
  id: string;
  slug: string;
  name: Localized;
  description: Localized;
  image_url: string | null;
  availability: { open: boolean; paused: boolean };
};

export type DiscoveryProduct = {
  type: "product";
  id: string;
  restaurant: { id: string; slug: string; name: Localized };
  name: Localized;
  description: Localized;
  price: { amount: string; currency: string };
  image_url: string | null;
  availability: { open: boolean; paused: boolean; in_stock: boolean };
};

export type DiscoveryItem = DiscoveryRestaurant | DiscoveryProduct;
export type Point = { latitude: string; longitude: string };
type Result<T> = { status: "ok"; data: T } | { status: "failed" };
const failed = { status: "failed" } as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}

function localized(value: unknown): value is Localized {
  return record(value) && typeof value.ar === "string" && /\S/.test(value.ar)
    && typeof value.en === "string" && /\S/.test(value.en);
}

function slug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function media(value: unknown): value is string | null {
  return value === null || (typeof value === "string"
    && /^https:\/\/[^/?#@\s]+(?:[/?#]\S*)?$/.test(value) && URL.canParse(value));
}

function restaurantRef(value: unknown): value is DiscoveryProduct["restaurant"] {
  return record(value) && uuid(value.id) && slug(value.slug) && localized(value.name);
}

function restaurant(value: unknown): value is DiscoveryRestaurant {
  return record(value) && value.type === "restaurant"
    && uuid(value.id) && slug(value.slug) && localized(value.name)
    && localized(value.description) && media(value.image_url)
    && record(value.availability) && typeof value.availability.open === "boolean"
    && typeof value.availability.paused === "boolean";
}

function product(value: unknown): value is DiscoveryProduct {
  return record(value) && value.type === "product"
    && uuid(value.id) && restaurantRef(value.restaurant)
    && localized(value.name) && localized(value.description)
    && record(value.price)
    && typeof value.price.amount === "string"
    && /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(value.price.amount)
    && typeof value.price.currency === "string" && /^[A-Z]{3}$/.test(value.price.currency)
    && media(value.image_url)
    && record(value.availability) && typeof value.availability.open === "boolean"
    && typeof value.availability.paused === "boolean"
    && typeof value.availability.in_stock === "boolean";
}

export function decodeDiscovery(body: unknown): DiscoveryItem[] | null {
  if (!record(body) || !Array.isArray(body.items) || body.items.length > 50) return null;
  const items: DiscoveryItem[] = [];
  const seen = new Set<string>();
  for (const entry of body.items) {
    const item = restaurant(entry) ? entry : product(entry) ? entry : null;
    if (!item) return null;
    const key = `${item.type}:${item.id.toLowerCase()}`;
    if (seen.has(key)) return null;
    seen.add(key);
    items.push(item);
  }
  return items;
}

const coordinate = /^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$/;

export function validPoint(point: Point | undefined): boolean {
  if (!point) return true;
  if (!coordinate.test(point.latitude) || !coordinate.test(point.longitude)) return false;
  return Math.abs(Number(point.latitude)) <= 90 && Math.abs(Number(point.longitude)) <= 180;
}

export async function searchDiscovery(
  query: string, point?: Point, limit = 20,
): Promise<Result<DiscoveryItem[]>> {
  const term = query.trim().replace(/\s+/gu, " ");
  if (!term || term.length > 80 || !validPoint(point) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    return failed;
  }
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;
  try {
    const url = new URL("/api/v1/discovery/search", origin);
    url.searchParams.set("q", term);
    if (point) {
      url.searchParams.set("latitude", point.latitude);
      url.searchParams.set("longitude", point.longitude);
    }
    url.searchParams.set("limit", String(limit));
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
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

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
  requires_choices?: boolean;
};

export type DiscoveryItem = DiscoveryRestaurant | DiscoveryProduct;
export type Point = { latitude: string; longitude: string };
export type DiscoverySort = "relevance" | "price_asc" | "price_desc";
export type DiscoveryPage = {
  items: DiscoveryItem[];
  total: number;
  offset: number;
  limit: number;
  has_more: boolean;
};
export type DiscoverySearchOptions = {
  minPrice?: string;
  maxPrice?: string;
  sort?: DiscoverySort;
  limit?: number;
  offset?: number;
};

type Result<T> = { status: "ok"; data: T } | { status: "failed" };
const failed = { status: "failed" } as const;

export const DISCOVERY_SORTS: readonly DiscoverySort[] = ["relevance", "price_asc", "price_desc"];
export const DISCOVERY_DEFAULT_LIMIT = 20;
export const DISCOVERY_MAX_LIMIT = 50;
export const DISCOVERY_MAX_OFFSET = 10000;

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
    && typeof value.availability.in_stock === "boolean"
    && (value.requires_choices === undefined || typeof value.requires_choices === "boolean");
}

export function decodeDiscovery(body: unknown): DiscoveryItem[] | null {
  if (!record(body) || !Array.isArray(body.items) || body.items.length > DISCOVERY_MAX_LIMIT) return null;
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

export function decodeDiscoveryPage(body: unknown): DiscoveryPage | null {
  const items = decodeDiscovery(body);
  if (!items || !record(body)) return null;
  const { total, offset, limit, has_more } = body;
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return null;
  if (typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > DISCOVERY_MAX_OFFSET) return null;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > DISCOVERY_MAX_LIMIT) return null;
  if (typeof has_more !== "boolean") return null;
  return { items, total, offset, limit, has_more };
}

const coordinate = /^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$/;
const pricePattern = /^(0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/;

export function validPoint(point: Point | undefined): boolean {
  if (!point) return true;
  if (!coordinate.test(point.latitude) || !coordinate.test(point.longitude)) return false;
  return Math.abs(Number(point.latitude)) <= 90 && Math.abs(Number(point.longitude)) <= 180;
}

function priceCents(value: string): number {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function validPrice(value: string | undefined): boolean {
  if (value === undefined) return true;
  return pricePattern.test(value);
}

export function validPriceRange(minPrice?: string, maxPrice?: string): boolean {
  if (!validPrice(minPrice) || !validPrice(maxPrice)) return false;
  if (minPrice !== undefined && maxPrice !== undefined) {
    return priceCents(minPrice) <= priceCents(maxPrice);
  }
  return true;
}

export function validSort(value: unknown): value is DiscoverySort {
  return typeof value === "string" && (DISCOVERY_SORTS as readonly string[]).includes(value);
}

export async function searchDiscoveryPage(
  query: string,
  point?: Point,
  options: DiscoverySearchOptions = {},
): Promise<Result<DiscoveryPage>> {
  const term = query.trim().replace(/\s+/gu, " ");
  const limit = options.limit ?? DISCOVERY_DEFAULT_LIMIT;
  const offset = options.offset ?? 0;
  const sort = options.sort ?? "relevance";
  const { minPrice, maxPrice } = options;
  if (
    !term || term.length > 80
    || !validPoint(point)
    || !validPriceRange(minPrice, maxPrice)
    || !validSort(sort)
    || !Number.isInteger(limit) || limit < 1 || limit > DISCOVERY_MAX_LIMIT
    || !Number.isInteger(offset) || offset < 0 || offset > DISCOVERY_MAX_OFFSET
  ) {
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
    if (minPrice !== undefined) url.searchParams.set("min_price", minPrice);
    if (maxPrice !== undefined) url.searchParams.set("max_price", maxPrice);
    if (sort !== "relevance") url.searchParams.set("sort", sort);
    url.searchParams.set("limit", String(limit));
    if (offset > 0) url.searchParams.set("offset", String(offset));
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return failed;
    }
    if (response.status !== 200) return failed;
    const body = await response.json();
    const page = decodeDiscoveryPage(body);
    if (page !== null) return { status: "ok", data: page };
    const items = decodeDiscovery(body);
    if (items === null) return failed;
    return { status: "ok", data: { items, total: items.length, offset, limit, has_more: false } };
  } catch {
    return failed;
  }
}

export async function searchDiscovery(
  query: string, point?: Point, limit = DISCOVERY_DEFAULT_LIMIT,
): Promise<Result<DiscoveryItem[]>> {
  const result = await searchDiscoveryPage(query, point, { limit });
  if (result.status !== "ok") return failed;
  return { status: "ok", data: result.data.items };
}

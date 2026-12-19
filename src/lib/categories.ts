import type { DiscoveryItem, DiscoveryProduct, DiscoveryRestaurant, Point } from "./discovery";

export type MarketplaceCategory = {
  id: string;
  slug: string;
  name: { ar: string; en: string };
  image_url: string | null;
  sort_order: number;
  item_count: number;
  items: DiscoveryItem[];
};

type Result<T> = { status: "ok"; data: T } | { status: "not_found" } | { status: "failed" };

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const coordinatePattern = /^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function isLocalized(value: unknown): value is { ar: string; en: string } {
  return isRecord(value)
    && typeof value.ar === "string" && /\S/.test(value.ar)
    && typeof value.en === "string" && /\S/.test(value.en);
}

function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && slugPattern.test(value);
}

function isMedia(value: unknown): value is string | null {
  return value === null || (typeof value === "string"
    && /^https:\/\/[^/?#@\s]+(?:[/?#]\S*)?$/.test(value) && URL.canParse(value));
}

function isRestaurant(value: unknown): value is DiscoveryRestaurant {
  return isRecord(value) && value.type === "restaurant"
    && isUuid(value.id) && isSlug(value.slug) && isLocalized(value.name)
    && isLocalized(value.description) && isMedia(value.image_url)
    && isRecord(value.availability) && typeof value.availability.open === "boolean"
    && typeof value.availability.paused === "boolean";
}

function isProduct(value: unknown): value is DiscoveryProduct {
  return isRecord(value) && value.type === "product"
    && isUuid(value.id)
    && isRecord(value.restaurant) && isUuid(value.restaurant.id)
    && isSlug(value.restaurant.slug) && isLocalized(value.restaurant.name)
    && isLocalized(value.name) && isLocalized(value.description)
    && isRecord(value.price)
    && typeof value.price.amount === "string"
    && /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(value.price.amount)
    && typeof value.price.currency === "string" && /^[A-Z]{3}$/.test(value.price.currency)
    && isMedia(value.image_url)
    && isRecord(value.availability) && typeof value.availability.open === "boolean"
    && typeof value.availability.paused === "boolean"
    && typeof value.availability.in_stock === "boolean"
    && (value.requires_choices === undefined || typeof value.requires_choices === "boolean");
}

function validCategoryPoint(point: Point | undefined): boolean {
  if (!point) return true;
  if (!coordinatePattern.test(point.latitude) || !coordinatePattern.test(point.longitude)) {
    return false;
  }
  return Math.abs(Number(point.latitude)) <= 90 && Math.abs(Number(point.longitude)) <= 180;
}

export function categoryHref(root: string, slug: string): string {
  const params = new URLSearchParams({ category: slug });
  return `${root}/categories?${params}`;
}

export function decodeCategories(body: unknown): MarketplaceCategory[] | null {
  if (!isRecord(body) || !Array.isArray(body.items) || body.items.length > 100) return null;
  const categories: MarketplaceCategory[] = [];
  const seen = new Set<string>();
  for (const entry of body.items) {
    if (!isRecord(entry)) return null;
    if (!isUuid(entry.id) || !isSlug(entry.slug) || seen.has(entry.slug)) return null;
    if (!isLocalized(entry.name) || !isMedia(entry.image_url)) return null;
    if (typeof entry.sort_order !== "number" || !Number.isInteger(entry.sort_order) || entry.sort_order < 0) return null;
    if (!Array.isArray(entry.items) || entry.items.length === 0 || entry.items.length > 50) return null;
    const items: DiscoveryItem[] = [];
    const seenItems = new Set<string>();
    for (const rawItem of entry.items) {
      const item = isRestaurant(rawItem) ? rawItem : isProduct(rawItem) ? rawItem : null;
      if (!item) return null;
      const key = `${item.type}:${item.id.toLowerCase()}`;
      if (seenItems.has(key)) return null;
      seenItems.add(key);
      items.push(item);
    }
    if (typeof entry.item_count !== "number" || entry.item_count !== items.length) return null;
    seen.add(entry.slug);
    categories.push({
      id: entry.id,
      slug: entry.slug,
      name: entry.name,
      image_url: entry.image_url,
      sort_order: entry.sort_order,
      item_count: items.length,
      items,
    });
  }
  return categories;
}

export async function fetchCategories(
  point?: Point,
  slug?: string,
): Promise<Result<MarketplaceCategory[]>> {
  if (!validCategoryPoint(point)) return { status: "failed" };
  if (slug !== undefined && !isSlug(slug)) return { status: "failed" };
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return { status: "failed" };
  try {
    const url = new URL("/api/v1/discovery/categories", origin);
    if (point) {
      url.searchParams.set("latitude", point.latitude);
      url.searchParams.set("longitude", point.longitude);
    }
    if (slug !== undefined) {
      url.searchParams.set("slug", slug);
    }
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return { status: "failed" };
    }
    if (response.status === 404) return { status: "not_found" };
    if (response.status !== 200) return { status: "failed" };
    const decoded = decodeCategories(await response.json());
    return decoded === null ? { status: "failed" } : { status: "ok", data: decoded };
  } catch {
    return { status: "failed" };
  }
}

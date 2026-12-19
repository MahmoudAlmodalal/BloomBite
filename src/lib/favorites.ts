import type { DiscoveryItem, Point } from "./discovery";

export type FavoriteTargetType = "restaurant" | "product";

export type FavoriteEntry = {
  target_type: FavoriteTargetType;
  target_id: string;
  available: boolean;
  target: DiscoveryItem | null;
  created_at: string;
};

const UUID_RE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const COORD_RE = /^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRICE_RE = /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLocalized(value: unknown): value is { ar: string; en: string } {
  return (
    isRecord(value) &&
    typeof value.ar === "string" &&
    /\S/.test(value.ar) &&
    typeof value.en === "string" &&
    /\S/.test(value.en)
  );
}

function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && SLUG_RE.test(value);
}

function isMedia(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" &&
      /^https:\/\/[^/?#@\s]+(?:[/?#]\S*)?$/.test(value) &&
      URL.canParse(value))
  );
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function decodeTarget(value: unknown, expectedType: FavoriteTargetType, expectedId: string): DiscoveryItem | null {
  if (!isRecord(value)) return null;
  if (value.type !== expectedType || !isUuid(value.id) || value.id.toLowerCase() !== expectedId.toLowerCase()) {
    return null;
  }
  if (!isLocalized(value.name) || !isLocalized(value.description) || !isMedia(value.image_url) || !isRecord(value.availability)) {
    return null;
  }
  if (typeof value.availability.open !== "boolean" || typeof value.availability.paused !== "boolean") {
    return null;
  }
  if (expectedType === "restaurant") {
    if (!isSlug(value.slug)) return null;
    return value as unknown as DiscoveryItem;
  }
  if (
    !isRecord(value.restaurant) ||
    !isUuid(value.restaurant.id) ||
    !isSlug(value.restaurant.slug) ||
    !isLocalized(value.restaurant.name) ||
    !isRecord(value.price) ||
    typeof value.price.amount !== "string" ||
    !PRICE_RE.test(value.price.amount) ||
    typeof value.price.currency !== "string" ||
    !CURRENCY_RE.test(value.price.currency) ||
    typeof value.availability.in_stock !== "boolean"
  ) {
    return null;
  }
  return value as unknown as DiscoveryItem;
}

export function favoriteKey(targetType: FavoriteTargetType, targetId: string): string {
  return `${targetType}:${targetId.toLowerCase()}`;
}

export function decodeFavorites(body: unknown): FavoriteEntry[] | null {
  if (!isRecord(body) || !Array.isArray(body.favorites)) return null;
  const entries: FavoriteEntry[] = [];
  const seen = new Set<string>();
  for (const raw of body.favorites) {
    if (!isRecord(raw)) return null;
    const type = raw.target_type;
    const id = raw.target_id;
    if ((type !== "restaurant" && type !== "product") || !isUuid(id)) return null;
    if (typeof raw.available !== "boolean" || typeof raw.created_at !== "string" || !raw.created_at) {
      return null;
    }
    const key = favoriteKey(type, id);
    if (seen.has(key)) return null;
    seen.add(key);
    if (!raw.available) {
      // Hidden / unavailable entries must never carry target details.
      if (raw.target !== null) return null;
      entries.push({
        target_type: type,
        target_id: id.toLowerCase(),
        available: false,
        target: null,
        created_at: raw.created_at,
      });
      continue;
    }
    const target = decodeTarget(raw.target, type, id);
    if (!target) return null;
    entries.push({
      target_type: type,
      target_id: id.toLowerCase(),
      available: true,
      target,
      created_at: raw.created_at,
    });
  }
  return entries;
}

export function favoritesPath(point?: Point): string | null {
  if (!point) return "account/favorites";
  if (!COORD_RE.test(point.latitude) || !COORD_RE.test(point.longitude)) return null;
  if (Math.abs(Number(point.latitude)) > 90 || Math.abs(Number(point.longitude)) > 180) return null;
  const params = new URLSearchParams({
    latitude: point.latitude,
    longitude: point.longitude,
  });
  return `account/favorites?${params.toString()}`;
}

export function safeReturnTo(value: string | undefined | null, fallback = "/account/favorites"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  return value;
}

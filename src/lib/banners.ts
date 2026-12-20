export type PromotionLocale = "ar" | "en";

export type PromotionBanner = {
  id: number;
  title: string;
  image_url: string;
  restaurant_id: string;
  restaurant_slug: string;
  item_id: string | null;
};

type ListResult = { status: "ok"; data: PromotionBanner[] } | { status: "failed" };
type SingleResult =
  | { status: "ok"; data: PromotionBanner }
  | { status: "missing" }
  | { status: "failed" };

const failed = { status: "failed" } as const;
const missing = { status: "missing" } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}

function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function isSafeImageUrl(value: unknown): value is string {
  return typeof value === "string"
    && /^https:\/\/[^/?#@\s]+(?:[/?#]\S*)?$/.test(value)
    && URL.canParse(value);
}

export function isValidLocale(value: unknown): value is PromotionLocale {
  return value === "ar" || value === "en";
}

export function parseBannerId(value: string): number | null {
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function decodeBanner(value: unknown): PromotionBanner | null {
  if (!isRecord(value)) return null;
  const { id, title, image_url, restaurant_id, restaurant_slug, item_id } = value;
  if (
    typeof id !== "number" || !Number.isSafeInteger(id) || id < 1
    || typeof title !== "string" || !/\S/.test(title)
    || !isSafeImageUrl(image_url)
    || !isUuid(restaurant_id)
    || !isSlug(restaurant_slug)
    || (item_id !== null && !isUuid(item_id))
  ) {
    return null;
  }
  return { id, title, image_url, restaurant_id, restaurant_slug, item_id };
}

export function decodeBanners(body: unknown): PromotionBanner[] | null {
  if (!isRecord(body) || !Array.isArray(body.banners)) return null;
  const seen = new Set<number>();
  const banners: PromotionBanner[] = [];
  for (const entry of body.banners) {
    const banner = decodeBanner(entry);
    if (!banner || seen.has(banner.id)) return null;
    seen.add(banner.id);
    banners.push(banner);
  }
  return banners;
}

export function bannerHref(banner: PromotionBanner, root = ""): string {
  const base = `${root}/restaurants/${banner.restaurant_slug}`;
  return banner.item_id ? `${base}?dish=${encodeURIComponent(banner.item_id)}` : base;
}

function isJsonResponse(response: Response): boolean {
  return response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

export async function getBanners(locale: PromotionLocale): Promise<ListResult> {
  if (!isValidLocale(locale)) return failed;
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;
  try {
    const url = new URL("/api/v1/promotions/banners", origin);
    url.searchParams.set("locale", locale);
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!isJsonResponse(response) || response.status !== 200) return failed;
    const banners = decodeBanners(await response.json());
    return banners === null ? failed : { status: "ok", data: banners };
  } catch {
    return failed;
  }
}

export async function getBanner(id: number, locale: PromotionLocale): Promise<SingleResult> {
  if (!Number.isSafeInteger(id) || id < 1 || !isValidLocale(locale)) return failed;
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;
  try {
    const url = new URL(`/api/v1/promotions/banners/${id}`, origin);
    url.searchParams.set("locale", locale);
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return missing;
    if (!isJsonResponse(response) || response.status !== 200) return failed;
    const banner = decodeBanner(await response.json());
    return banner === null ? failed : { status: "ok", data: banner };
  } catch {
    return failed;
  }
}

type Localized = { ar: string; en: string };
type Described = { id: string; name: Localized; description: Localized };
export type Restaurant = Described & { slug: string; cover_url: string | null };

type Result<T> = { status: "ok"; data: T } | { status: "missing" | "failed" };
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

function media(value: unknown): value is string | null {
  return value === null || (typeof value === "string"
    && /^https:\/\/[^/?#@\s]+(?:[/?#]\S*)?$/.test(value) && URL.canParse(value));
}

function restaurant(value: unknown): value is Restaurant {
  return record(value) && uuid(value.id) && localized(value.name) && localized(value.description)
    && typeof value.slug === "string" && value.slug.length <= 80
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug) && media(value.cover_url);
}

async function read<T>(path: string, decode: (body: unknown) => T | null): Promise<Result<T>> {
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;

  try {
    const url = new URL("/api/v1/restaurants" + path, origin);
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return failed;
    }
    const body: unknown = await response.json();
    if (path && record(body) && record(body.error) && uuid(body.error.request_id)) {
      if ((response.status === 404 && body.error.code === "restaurant_not_found") ||
          (response.status === 400 && body.error.code === "invalid_slug")) {
        return { status: "missing" };
      }
    }
    if (response.status !== 200) return failed;
    const data = decode(body);
    return data === null ? failed : { status: "ok", data };
  } catch {
    return failed;
  }
}

function uniqueIds(entries: { id: string }[]) {
  return new Set(entries.map(entry => entry.id.toLowerCase())).size === entries.length;
}

export function getRestaurants(): Promise<Result<Restaurant[]>> {
  return read("", body => record(body) && Array.isArray(body.items) && body.items.every(restaurant)
    && uniqueIds(body.items) && new Set(body.items.map(entry => entry.slug)).size === body.items.length
    ? body.items : null);
}

export type Dish = Described & {
  image_url: string | null;
  price: { amount: string; currency: string };
};
export type Section = { id: string; name: Localized; items: Dish[] };
export type Menu = Restaurant & { sections: Section[] };

function dish(value: unknown): value is Dish {
  return record(value) && uuid(value.id) && localized(value.name) && localized(value.description)
    && media(value.image_url) && record(value.price)
    && typeof value.price.amount === "string" && /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(value.price.amount)
    && typeof value.price.currency === "string" && /^[A-Z]{3}$/.test(value.price.currency);
}

function section(value: unknown): value is Section {
  return record(value) && uuid(value.id) && localized(value.name)
    && Array.isArray(value.items) && value.items.every(dish);
}

function menu(value: unknown): value is Menu {
  return restaurant(value) && "sections" in value && Array.isArray(value.sections)
    && value.sections.every(section) && uniqueIds(value.sections)
    && uniqueIds(value.sections.flatMap(section => section.items));
}

export async function getMenu(slug: string): Promise<Result<Menu>> {
  if (slug === "." || slug === ".." || !slug) return { status: "missing" };
  return read("/" + encodeURIComponent(slug), body => menu(body) && body.slug === slug ? body : null);
}

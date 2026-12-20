export type RatingDistribution = Record<"1" | "2" | "3" | "4" | "5", number>;

export type RatingSummary = {
  restaurant_id: string;
  slug: string;
  count: number;
  average: number | null;
  distribution: RatingDistribution;
};

export type PublicReview = {
  id: string;
  restaurant_id: string;
  rating: number;
  text: string;
  reply?: string;
  has_photo?: boolean;
  published_at: string | null;
  created_at: string;
};

export type PublicReviewsPage = {
  restaurant: {
    id: string;
    slug: string;
    name: { ar: string; en: string };
  };
  summary: RatingSummary;
  filter: { rating: number | null };
  filtered_count: number;
  reviews: PublicReview[];
};

const STARS = ["1", "2", "3", "4", "5"] as const;
const UUID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && SLUG_PATTERN.test(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isStarInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

export function parseStarRating(value: string | string[] | null | undefined): number | null {
  if (typeof value !== "string") return null;
  return /^[1-5]$/.test(value) ? Number(value) : null;
}

export function formatRating(average: number): string {
  return average.toFixed(1);
}

function decodeDistribution(value: unknown): RatingDistribution | null {
  if (!record(value)) return null;
  const result = {} as RatingDistribution;
  for (const star of STARS) {
    const count = value[star];
    if (!isNonNegativeInt(count)) return null;
    result[star] = count;
  }
  return result;
}

function decodeSummary(value: unknown): RatingSummary | null {
  if (!record(value)) return null;
  const { restaurant_id, slug, count, average, distribution } = value;
  if (!isUuid(restaurant_id) || !isSlug(slug) || !isNonNegativeInt(count)) return null;
  const decodedDist = decodeDistribution(distribution);
  if (!decodedDist) return null;
  const distTotal = STARS.reduce((sum, star) => sum + decodedDist[star], 0);
  if (distTotal !== count) return null;
  if (count === 0) {
    if (average !== null) return null;
  } else if (typeof average !== "number" || !Number.isFinite(average) || average < 1 || average > 5) {
    return null;
  }
  return { restaurant_id, slug, count, average: average as number | null, distribution: decodedDist };
}

export function decodeRatingSummaries(body: unknown): RatingSummary[] | null {
  if (!record(body) || !Array.isArray(body.items)) return null;
  const items: RatingSummary[] = [];
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  for (const entry of body.items) {
    const summary = decodeSummary(entry);
    if (!summary) return null;
    const idKey = summary.restaurant_id.toLowerCase();
    if (seenIds.has(idKey) || seenSlugs.has(summary.slug)) return null;
    seenIds.add(idKey);
    seenSlugs.add(summary.slug);
    items.push(summary);
  }
  return items;
}

function decodeReview(value: unknown, restaurantId: string, ratingFilter: number | null): PublicReview | null {
  if (!record(value)) return null;
  const { id, restaurant_id, rating, text, published_at, created_at } = value;
  if (!isUuid(id) || !isUuid(restaurant_id)) return null;
  if (restaurant_id.toLowerCase() !== restaurantId.toLowerCase()) return null;
  if (!isStarInt(rating)) return null;
  if (ratingFilter !== null && rating !== ratingFilter) return null;
  if (typeof text !== "string") return null;
  if (published_at !== null && typeof published_at !== "string") return null;
  if (typeof created_at !== "string" || !created_at) return null;
  return {
    id, restaurant_id, rating, text, published_at, created_at,
    ...(typeof value.reply === "string" && value.reply ? { reply: value.reply } : {}),
    ...(value.has_photo === true ? { has_photo: true } : {}),
  };
}

export function decodePublicReviews(body: unknown): PublicReviewsPage | null {
  if (!record(body)) return null;
  const { restaurant, summary, filter, filtered_count, reviews } = body;
  if (!record(restaurant) || !isUuid(restaurant.id) || !isSlug(restaurant.slug) || !record(restaurant.name)) {
    return null;
  }
  if (typeof restaurant.name.ar !== "string" || typeof restaurant.name.en !== "string") return null;
  const decodedSummary = decodeSummary(summary);
  if (!decodedSummary) return null;
  if (decodedSummary.restaurant_id.toLowerCase() !== restaurant.id.toLowerCase()
    || decodedSummary.slug !== restaurant.slug) {
    return null;
  }
  if (!record(filter)) return null;
  const ratingFilter = filter.rating;
  if (ratingFilter !== null && !isStarInt(ratingFilter)) return null;
  if (!isNonNegativeInt(filtered_count) || !Array.isArray(reviews) || reviews.length !== filtered_count) {
    return null;
  }
  const decodedReviews: PublicReview[] = [];
  const seen = new Set<string>();
  for (const entry of reviews) {
    const item = decodeReview(entry, restaurant.id, ratingFilter);
    if (!item) return null;
    const key = item.id.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    decodedReviews.push(item);
  }
  return {
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: { ar: restaurant.name.ar, en: restaurant.name.en },
    },
    summary: decodedSummary,
    filter: { rating: ratingFilter },
    filtered_count,
    reviews: decodedReviews,
  };
}

function isJson(response: Response): boolean {
  return response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

export async function fetchPublicRatings(
  signal?: AbortSignal,
): Promise<{ status: "ok"; data: RatingSummary[] } | { status: "failed" }> {
  try {
    const response = await fetch("/api/v1/account/public-ratings", {
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok || !isJson(response)) return { status: "failed" };
    const data = decodeRatingSummaries(await response.json());
    return data === null ? { status: "failed" } : { status: "ok", data };
  } catch {
    return { status: "failed" };
  }
}

export async function fetchPublicReviews(
  params: { slug?: string; restaurantId?: string; rating?: number | null },
  signal?: AbortSignal,
): Promise<{ status: "ok"; data: PublicReviewsPage } | { status: "missing" | "failed" }> {
  const query = new URLSearchParams();
  if (params.slug) query.set("slug", params.slug);
  else if (params.restaurantId) query.set("restaurant_id", params.restaurantId);
  else return { status: "missing" };
  if (params.rating !== null && params.rating !== undefined) {
    query.set("rating", String(params.rating));
  }
  try {
    const response = await fetch(`/api/v1/account/public-reviews?${query.toString()}`, {
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!isJson(response)) return { status: "failed" };
    if (response.status === 404) return { status: "missing" };
    if (response.status !== 200) return { status: "failed" };
    const data = decodePublicReviews(await response.json());
    return data === null ? { status: "failed" } : { status: "ok", data };
  } catch {
    return { status: "failed" };
  }
}

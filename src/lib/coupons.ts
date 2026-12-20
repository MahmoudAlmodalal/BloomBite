export type CouponLocale = "ar" | "en";

export type PromotionCoupon = {
  code: string;
  title: string;
  terms: string;
  benefit: string;
  targets: string;
  minimum_spend: string;
  currency: string;
  usage: string;
  expires_at: string;
};

type ListResult = { status: "ok"; data: PromotionCoupon[] } | { status: "failed" };
const failed = { status: "failed" } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && /\S/.test(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

export function isValidCouponLocale(value: unknown): value is CouponLocale {
  return value === "ar" || value === "en";
}

export function decodeCoupon(value: unknown): PromotionCoupon | null {
  if (!isRecord(value)) return null;
  const { code, title, terms, benefit, targets, minimum_spend, currency, usage, expires_at } = value;
  if (
    !isNonEmptyString(code)
    || !isNonEmptyString(title)
    || typeof terms !== "string"
    || !isNonEmptyString(benefit)
    || !isNonEmptyString(targets)
    || !isNonEmptyString(minimum_spend)
    || !isNonEmptyString(currency)
    || !isNonEmptyString(usage)
    || !isIsoDate(expires_at)
  ) {
    return null;
  }
  return { code, title, terms, benefit, targets, minimum_spend, currency, usage, expires_at };
}

export function decodeCoupons(body: unknown): PromotionCoupon[] | null {
  if (!isRecord(body) || !Array.isArray(body.coupons)) return null;
  const seen = new Set<string>();
  const coupons: PromotionCoupon[] = [];
  for (const entry of body.coupons) {
    const coupon = decodeCoupon(entry);
    if (!coupon || seen.has(coupon.code)) return null;
    seen.add(coupon.code);
    coupons.push(coupon);
  }
  return coupons;
}

export function filterActiveCoupons(coupons: readonly PromotionCoupon[], now = Date.now()): PromotionCoupon[] {
  return coupons.filter(coupon => Date.parse(coupon.expires_at) > now);
}

export function formatCouponExpiry(value: string, locale: CouponLocale): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "en" ? "en" : "ar", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function isJsonResponse(response: Response): boolean {
  return response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

export async function getCoupons(locale: CouponLocale): Promise<ListResult> {
  if (!isValidCouponLocale(locale)) return failed;
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin) return failed;
  try {
    const url = new URL("/api/v1/promotions/coupons", origin);
    url.searchParams.set("locale", locale);
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!isJsonResponse(response) || response.status !== 200) return failed;
    const coupons = decodeCoupons(await response.json());
    return coupons === null ? failed : { status: "ok", data: coupons };
  } catch {
    return failed;
  }
}

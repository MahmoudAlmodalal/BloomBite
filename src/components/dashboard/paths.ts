import {
  isSafeRelativePath,
  resolveConsoleHref,
  type RolloutGroup,
  type RolloutInput,
} from "@/lib/rollout";

const STATIC_PREFIX_PATTERN = /^\/(?:en\/dark|ar\/dark|en)(?=\/|$)/;
const SAFE_HASH_PATTERN = /^#[a-zA-Z0-9:_-]{1,120}$/;
const ORDER_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PUBLIC_ORDER_REF_PATTERN = /^BB-[A-Z0-9]+(?:-[A-Z0-9]+)*$/i;
const ORDER_TOKEN_PARAM_PATTERN = /^[a-z_]{1,32}$/;
const ORDER_HAS_CASE_VALUES = new Set(["yes", "no", "open"]);
const ORDERS_ALLOWED_PARAMS = new Set([
  "order_id",
  "q",
  "status",
  "payment_status",
  "queue",
  "has_case",
  "page",
  "page_size",
]);

export function isOrderUuid(value: string): boolean {
  return ORDER_ID_PATTERN.test(value.trim());
}

export function isPublicOrderReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length <= 24 && PUBLIC_ORDER_REF_PATTERN.test(trimmed);
}

const SENSITIVE_PARAMS = new Set([
  "email",
  "phone",
  "token",
  "csrfmiddlewaretoken",
  "password",
  "secret",
  "otp",
  "totp",
  "code",
  "authorization",
  "cookie",
  "session",
  "bb_session",
  "grant_id",
  "next",
  "redirect",
  "return_to",
  "returnto",
]);

const LEGACY_GRANT_QUERY_KEYS = new Set(["banners", "promotions_usage"]);

export function isDashboardRoute(path: string): boolean {
  if (!isSafeRelativePath(path)) return false;
  const parsed = new URL(path, "https://bloombite.local");
  const normalized = parsed.pathname.replace(STATIC_PREFIX_PATTERN, "");
  return (
    normalized === "/admin" ||
    normalized.startsWith("/admin/") ||
    normalized === "/workspace" ||
    normalized.startsWith("/workspace/")
  );
}

export function resolveDashboardReturnTo(raw: string | null): string | null {
  if (!raw || !isSafeRelativePath(raw)) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw, "https://bloombite.local");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://bloombite.local" || parsed.username || parsed.password) {
    return null;
  }
  const normalizedPath = parsed.pathname.replace(STATIC_PREFIX_PATTERN, "");
  const isAdmin = normalizedPath === "/admin" || normalizedPath.startsWith("/admin/");
  const isWorkspace = normalizedPath === "/workspace" || normalizedPath.startsWith("/workspace/");
  if (!isAdmin && !isWorkspace) return null;
  if (normalizedPath === "/admin/customers") return normalizedPath;
  if (normalizedPath === "/admin/orders") {
    const cleanParams = new URLSearchParams();
    for (const [key, value] of parsed.searchParams) {
      if (!ORDERS_ALLOWED_PARAMS.has(key) || !value) continue;
      if (parsed.searchParams.getAll(key).length !== 1) continue;
      const trimmed = value.trim();
      if (!trimmed) continue;
      if (key === "order_id" && isOrderUuid(trimmed)) {
        cleanParams.set(key, trimmed);
      } else if (key === "q" && isPublicOrderReference(trimmed)) {
        cleanParams.set(key, trimmed);
      } else if (
        (key === "status" || key === "payment_status" || key === "queue") &&
        ORDER_TOKEN_PARAM_PATTERN.test(trimmed)
      ) {
        cleanParams.set(key, trimmed);
      } else if (key === "has_case" && ORDER_HAS_CASE_VALUES.has(trimmed)) {
        cleanParams.set(key, trimmed);
      } else if (
        key === "page" &&
        /^[1-9]\d{0,4}$/.test(trimmed) &&
        Number(trimmed) <= 10_000
      ) {
        cleanParams.set(key, trimmed);
      } else if (
        key === "page_size" &&
        /^[1-9]\d?$/.test(trimmed) &&
        Number(trimmed) <= 50
      ) {
        cleanParams.set(key, trimmed);
      }
    }
    const hash = SAFE_HASH_PATTERN.test(parsed.hash) ? parsed.hash : "";
    return `${normalizedPath}${cleanParams.size ? `?${cleanParams}` : ""}${hash}`;
  }

  const cleanParams = new URLSearchParams();
  for (const [key, value] of parsed.searchParams) {
    if (SENSITIVE_PARAMS.has(key.toLowerCase()) || !value) continue;
    cleanParams.append(key, value);
  }
  const hash = SAFE_HASH_PATTERN.test(parsed.hash) ? parsed.hash : "";
  return `${normalizedPath}${cleanParams.size ? `?${cleanParams}` : ""}${hash}`;
}

export function dashboardPathFromLocation(
  pathname: string,
  search: string,
  fallback: "/admin" | "/workspace",
): string {
  const candidate = `${pathname}${search ? (search.startsWith("?") ? search : `?${search}`) : ""}`;
  return resolveDashboardReturnTo(candidate) ?? fallback;
}

export function buildDashboardSectionHref(
  section: {
    key: string;
    group: RolloutGroup;
    href: string;
    legacy_href: string;
  },
  rolloutGroups: RolloutInput,
  activeGrantId: number | null,
): string {
  const resolved = resolveConsoleHref(
    section.group,
    rolloutGroups,
    section.href,
    section.legacy_href,
  );
  // Legacy banners and promotion usage views enforce require_scope on GET.
  if (
    resolved === section.legacy_href &&
    LEGACY_GRANT_QUERY_KEYS.has(section.key) &&
    activeGrantId !== null
  ) {
    const sep = resolved.includes("?") ? "&" : "?";
    return `${resolved}${sep}grant_id=${encodeURIComponent(String(activeGrantId))}`;
  }
  return resolved;
}

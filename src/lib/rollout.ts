export const ROLLOUT_GROUPS = [
  "overview",
  "onboarding",
  "platform_admin",
  "workspace",
  "orders",
  "delivery",
  "payments_ops",
  "support",
  "reports",
  "promotions",
  "finance_core",
  "finance_reconcile",
  "finance_settlement",
  "finance_reports",
  "payment_simulator",
] as const;

export type RolloutGroup = (typeof ROLLOUT_GROUPS)[number];

export type RolloutInput =
  | string
  | readonly string[]
  | ReadonlySet<RolloutGroup>
  | null
  | undefined;

export type QueryParamValue = string | number | boolean | null | undefined;

const ROLLOUT_GROUP_SET: ReadonlySet<string> = new Set(ROLLOUT_GROUPS);

// Defense-in-depth: never forward PII, credentials, CSRF tokens, or nested redirects.
const SENSITIVE_QUERY_PARAMS: ReadonlySet<string> = new Set([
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
]);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function parseRolloutGroups(raw?: string | readonly string[] | null): ReadonlySet<RolloutGroup> {
  if (!raw) return new Set();
  const items = typeof raw === "string" ? raw.split(",") : raw;
  const tokens = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string") continue;
    const normalized = item.trim().toLowerCase();
    if (normalized) tokens.add(normalized);
  }
  if (tokens.has("*") || tokens.has("all")) {
    return new Set(ROLLOUT_GROUPS);
  }
  const active = new Set<RolloutGroup>();
  for (const token of tokens) {
    if (ROLLOUT_GROUP_SET.has(token)) {
      active.add(token as RolloutGroup);
    }
  }
  return active;
}

export function isRolloutEnabled(group: RolloutGroup, rolloutGroups?: RolloutInput): boolean {
  if (!ROLLOUT_GROUP_SET.has(group)) return false;
  if (rolloutGroups instanceof Set) {
    return rolloutGroups.has(group);
  }
  return parseRolloutGroups(rolloutGroups as string | readonly string[] | null | undefined).has(group);
}

export function isSafeRelativePath(path: string): boolean {
  if (typeof path !== "string" || !path) return false;
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (path.includes("\\") || hasControlChars(path)) return false;
  const hashIndex = path.indexOf("#");
  const withoutHash = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const pathname = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  if (pathname.includes("://")) return false;
  const segments = pathname.split("/");
  if (segments.includes("..")) return false;
  return true;
}

export function resolveConsoleHref(
  group: RolloutGroup,
  rolloutGroups: RolloutInput,
  nextPath: string,
  legacyPath: string,
  params?: Record<string, QueryParamValue>,
  allowedParams?: readonly string[],
): string {
  if (!isSafeRelativePath(nextPath)) {
    throw new Error(`Unsafe Next.js console path: ${nextPath}`);
  }
  if (!isSafeRelativePath(legacyPath)) {
    throw new Error(`Unsafe legacy console path: ${legacyPath}`);
  }

  const base = isRolloutEnabled(group, rolloutGroups) ? nextPath : legacyPath;
  const hashIndex = base.indexOf("#");
  const fragment = hashIndex === -1 ? "" : base.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? base : base.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const pathname = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const existingQuery = queryIndex === -1 ? "" : withoutHash.slice(queryIndex + 1);

  const search = new URLSearchParams();
  if (existingQuery) {
    for (const [key, value] of new URLSearchParams(existingQuery).entries()) {
      if (!SENSITIVE_QUERY_PARAMS.has(key.toLowerCase()) && value && !hasControlChars(value)) {
        search.append(key, value);
      }
    }
  }

  if (params) {
    const allowedSet = allowedParams ? new Set(allowedParams) : null;
    for (const [key, rawValue] of Object.entries(params)) {
      if (allowedSet && !allowedSet.has(key)) continue;
      if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) continue;
      if (rawValue === null || rawValue === undefined || rawValue === "") continue;
      const value = String(rawValue);
      if (!value || hasControlChars(value)) continue;
      search.set(key, value);
    }
  }

  const query = search.toString();
  return `${pathname}${query ? `?${query}` : ""}${fragment}`;
}

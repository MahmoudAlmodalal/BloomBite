export type PushLocale = "ar" | "en";
export type PushPermission = "default" | "granted" | "denied" | "unsupported";
export type PushCategory = "operational" | "promotional";

export type PushDeviceState = {
  platform: "web" | "android" | "ios";
  permission_state: "default" | "granted" | "denied";
  locale: PushLocale;
  active: boolean;
};

export type PushPreferencesState = {
  operational_enabled: boolean;
  promotional_enabled: boolean;
  promotional_opted_in_at: string | null;
  channel: "test";
  delivery_enabled?: boolean;
  credentials_approved: boolean;
  consent_approved: boolean;
  device: PushDeviceState | null;
};

export type PushTestPayload = {
  channel: "test";
  category: PushCategory;
  title: string;
  body: string;
  destination: string;
};

export type PushOpenResult = {
  id: string;
  inbox_entry_id: string;
  category: PushCategory;
  destination: string;
  order_id: string | null;
};

export const PUSH_PREFERENCES_PATH = "account/push/preferences";
export const PUSH_DEVICE_PATH = "account/push/device";
export const PUSH_DEVICE_REMOVE_PATH = "account/push/device/remove";
export const PUSH_OPEN_PATH = "account/push/open";
export const PUSH_TEST_PATH = "account/push/test";
export const PUSH_DEVICE_STORAGE_KEY = "bloombite-push-device";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN_RE = /^[\x21-\x7e]{16,512}$/;
const PLATFORMS = new Set(["web", "android", "ios"]);
const PERMISSIONS = new Set(["default", "granted", "denied"]);
const LOCALES = new Set(["ar", "en"]);
const CATEGORIES = new Set(["operational", "promotional"]);

const GENERIC_PREVIEW: Record<PushCategory, Record<PushLocale, { title: string; body: string }>> = {
  operational: {
    en: {
      title: "BloomBite",
      body: "You have a new order or account update. Open the app to view it.",
    },
    ar: {
      title: "BloomBite",
      body: "لديك تحديث جديد في حسابك. افتح التطبيق لعرض التفاصيل.",
    },
  },
  promotional: {
    en: {
      title: "BloomBite",
      body: "You have a new offer available. Open the app to view it.",
    },
    ar: {
      title: "BloomBite",
      body: "لديك عرض جديد متاح. افتح التطبيق لعرض التفاصيل.",
    },
  },
};

export function normalizeBrowserPermission(value: unknown): PushPermission {
  if (value === "default" || value === "granted" || value === "denied") {
    return value;
  }
  return "unsupported";
}

export function isValidDeviceToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

export function isCanonicalUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function decodePushPreferences(payload: unknown): PushPreferencesState | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  if (
    typeof row.operational_enabled !== "boolean" ||
    typeof row.promotional_enabled !== "boolean" ||
    (row.promotional_opted_in_at !== null && typeof row.promotional_opted_in_at !== "string") ||
    row.channel !== "test" ||
    (row.delivery_enabled !== undefined && typeof row.delivery_enabled !== "boolean") ||
    typeof row.credentials_approved !== "boolean" ||
    typeof row.consent_approved !== "boolean"
  ) {
    return null;
  }
  if (row.promotional_enabled && row.promotional_opted_in_at === null) {
    return null;
  }

  let device: PushDeviceState | null = null;
  if (row.device !== null) {
    if (!row.device || typeof row.device !== "object") return null;
    const dev = row.device as Record<string, unknown>;
    if (
      typeof dev.platform !== "string" || !PLATFORMS.has(dev.platform) ||
      typeof dev.permission_state !== "string" || !PERMISSIONS.has(dev.permission_state) ||
      typeof dev.locale !== "string" || !LOCALES.has(dev.locale) ||
      typeof dev.active !== "boolean"
    ) {
      return null;
    }
    device = {
      platform: dev.platform as PushDeviceState["platform"],
      permission_state: dev.permission_state as PushDeviceState["permission_state"],
      locale: dev.locale as PushLocale,
      active: row.delivery_enabled !== false && dev.active,
    };
  }

  return {
    operational_enabled: row.operational_enabled,
    promotional_enabled: row.promotional_enabled,
    promotional_opted_in_at: row.promotional_opted_in_at,
    channel: "test",
    ...(row.delivery_enabled === undefined ? {} : { delivery_enabled: row.delivery_enabled }),
    credentials_approved: row.credentials_approved,
    consent_approved: row.consent_approved,
    device,
  };
}

export function decodePushTestPayload(payload: unknown): PushTestPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  if (
    row.channel !== "test" ||
    typeof row.category !== "string" || !CATEGORIES.has(row.category) ||
    typeof row.title !== "string" || !row.title ||
    typeof row.body !== "string" || !row.body ||
    typeof row.destination !== "string"
  ) {
    return null;
  }
  return {
    channel: "test",
    category: row.category as PushCategory,
    title: row.title,
    body: row.body,
    destination: row.destination,
  };
}

export function decodePushOpenResult(payload: unknown): PushOpenResult | null {
  if (!payload || typeof payload !== "object") return null;
  const row = payload as Record<string, unknown>;
  if (
    !isCanonicalUuid(row.id) ||
    !isCanonicalUuid(row.inbox_entry_id) ||
    typeof row.category !== "string" || !CATEGORIES.has(row.category) ||
    typeof row.destination !== "string" ||
    (row.order_id !== null && !isCanonicalUuid(row.order_id))
  ) {
    return null;
  }
  return {
    id: row.id,
    inbox_entry_id: row.inbox_entry_id,
    category: row.category as PushCategory,
    destination: row.destination,
    order_id: row.order_id,
  };
}

export function safePushDestination(raw: unknown, root: string): string {
  if (typeof raw !== "string") return `${root}/inbox`;
  if (raw === "/inbox") return `${root}/inbox`;
  if (/^\/help\?case=SC-[A-F0-9]{8}$/.test(raw)) return root + raw;
  if (raw.startsWith("/orders/")) {
    const orderId = raw.slice("/orders/".length);
    if (isCanonicalUuid(orderId)) return `${root}/orders/${encodeURIComponent(orderId)}`;
  }
  return `${root}/inbox`;
}

export function genericLockScreenPreview(
  locale: PushLocale,
  category: PushCategory,
): { title: string; body: string } {
  return GENERIC_PREVIEW[category][locale];
}

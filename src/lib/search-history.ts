export const SEARCH_HISTORY_KEY = "bloombite-search-history";
export const SEARCH_SNAPSHOT_KEY = "bloombite-search-snapshot";
export const SEARCH_MAX_LENGTH = 80;
export const DEFAULT_MAX_HISTORY = 8;
export const DEFAULT_SNAPSHOT_MAX_AGE_MS = 10 * 60 * 1000;

export type SearchStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type SearchFilters = Readonly<Record<string, string>>;

export type SearchSnapshotKey = {
  query: string;
  point?: string;
  filters?: SearchFilters;
};

/**
 * Device-local snapshot of search settings, loaded pagination offset, and scroll
 * position. Results themselves are never cached here so returning users always
 * see fresh availability, pricing, and catalog visibility.
 */
export type SearchSnapshot = {
  query: string;
  point: string;
  filters: Record<string, string>;
  offset: number;
  scrollTop: number;
  savedAt: number;
};

function defaultLocalStorage(): SearchStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function defaultSessionStorage(): SearchStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeSearchQuery(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/gu, " ").trim().slice(0, SEARCH_MAX_LENGTH).trim();
}

function historyKey(value: string): string {
  return normalizeSearchQuery(value)
    .toLowerCase()
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي");
}

/**
 * Loads recent searches from device-local storage only.
 * Never reads from or syncs with any remote account/server.
 */
export function loadSearchHistory(
  storage: SearchStorage | null = defaultLocalStorage(),
  options: { maxItems?: number } = {},
): string[] {
  if (!storage) return [];
  const maxItems = Math.max(1, Math.min(options.maxItems ?? DEFAULT_MAX_HISTORY, 25));
  try {
    const raw = storage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const items: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string") continue;
      const cleaned = normalizeSearchQuery(entry);
      if (!cleaned) continue;
      const key = historyKey(cleaned);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(cleaned);
      if (items.length >= maxItems) break;
    }
    return items;
  } catch {
    return [];
  }
}

export function recordSearchQuery(
  query: string,
  storage: SearchStorage | null = defaultLocalStorage(),
  options: { maxItems?: number } = {},
): string[] {
  const cleaned = normalizeSearchQuery(query);
  const existing = loadSearchHistory(storage, options);
  if (!cleaned || !storage) return existing;
  const maxItems = Math.max(1, Math.min(options.maxItems ?? DEFAULT_MAX_HISTORY, 25));
  const targetKey = historyKey(cleaned);
  const next = [cleaned, ...existing.filter(item => historyKey(item) !== targetKey)].slice(0, maxItems);
  try {
    storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage may be blocked or full; keep device-local persistence best-effort.
  }
  return next;
}

export function removeSearchQuery(
  query: string,
  storage: SearchStorage | null = defaultLocalStorage(),
  options: { maxItems?: number } = {},
): string[] {
  const existing = loadSearchHistory(storage, options);
  if (!storage) return existing;
  const targetKey = historyKey(query);
  const next = existing.filter(item => historyKey(item) !== targetKey);
  try {
    if (next.length === 0) storage.removeItem(SEARCH_HISTORY_KEY);
    else storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Best-effort local deletion.
  }
  return next;
}

export function clearSearchHistory(storage: SearchStorage | null = defaultLocalStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    // Best-effort local clear.
  }
}

function canonicalFilters(filters: SearchFilters | undefined): Record<string, string> {
  if (!filters) return {};
  const entries = Object.entries(filters)
    .filter((entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string" && entry[1].length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

function normalizeOffset(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000
    ? value
    : 0;
}

function snapshotSignature(key: SearchSnapshotKey): string {
  return JSON.stringify({
    query: normalizeSearchQuery(key.query),
    point: key.point ?? "",
    filters: canonicalFilters(key.filters),
  });
}

export function saveSearchSnapshot(
  snapshot: {
    query: string;
    point?: string;
    filters?: SearchFilters;
    offset?: number;
    scrollTop: number;
    savedAt?: number;
  },
  storage: SearchStorage | null = defaultSessionStorage(),
): void {
  if (!storage) return;
  const query = normalizeSearchQuery(snapshot.query);
  if (!query) {
    clearSearchSnapshot(storage);
    return;
  }
  const payload: SearchSnapshot = {
    query,
    point: snapshot.point ?? "",
    filters: canonicalFilters(snapshot.filters),
    offset: normalizeOffset(snapshot.offset),
    scrollTop: Number.isFinite(snapshot.scrollTop) ? Math.max(0, snapshot.scrollTop) : 0,
    savedAt: Number.isFinite(snapshot.savedAt) ? (snapshot.savedAt as number) : Date.now(),
  };
  try {
    storage.setItem(SEARCH_SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function readSearchSnapshot(
  expected: SearchSnapshotKey,
  storage: SearchStorage | null = defaultSessionStorage(),
  options: {
    now?: number;
    maxAgeMs?: number;
  } = {},
): SearchSnapshot | null {
  if (!storage) return null;
  const query = normalizeSearchQuery(expected.query);
  if (!query) return null;
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_SNAPSHOT_MAX_AGE_MS;
  try {
    const raw = storage.getItem(SEARCH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.savedAt !== "number" || !Number.isFinite(parsed.savedAt)) return null;
    if (now < parsed.savedAt || now - parsed.savedAt > maxAgeMs) return null;
    if (typeof parsed.query !== "string" || typeof parsed.point !== "string") return null;
    if (typeof parsed.scrollTop !== "number" || !Number.isFinite(parsed.scrollTop)) return null;
    if (typeof parsed.offset !== "number" || !Number.isInteger(parsed.offset) || parsed.offset < 0 || parsed.offset > 10_000) {
      return null;
    }
    const filters = isRecord(parsed.filters)
      ? canonicalFilters(parsed.filters as SearchFilters)
      : {};
    const actualKey: SearchSnapshotKey = {
      query: parsed.query,
      point: parsed.point,
      filters,
    };
    if (snapshotSignature(actualKey) !== snapshotSignature({ ...expected, query })) {
      return null;
    }
    return {
      query: normalizeSearchQuery(parsed.query),
      point: parsed.point,
      filters,
      offset: parsed.offset,
      scrollTop: Math.max(0, parsed.scrollTop),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearSearchSnapshot(storage: SearchStorage | null = defaultSessionStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SEARCH_SNAPSHOT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export type ActiveSearchRequest = {
  token: number;
  query: string;
  signal: AbortSignal;
};

/**
 * Coordinates overlapping discovery requests so delayed prior responses
 * never overwrite a newer search, while retry repeats the active query.
 */
export class SearchRequestTracker {
  private _token = 0;
  private _activeQuery = "";
  private _controller: AbortController | null = null;

  get activeQuery(): string {
    return this._activeQuery;
  }

  begin(rawQuery: string): ActiveSearchRequest {
    const query = normalizeSearchQuery(rawQuery);
    this._controller?.abort();
    const controller = new AbortController();
    this._controller = controller;
    this._activeQuery = query;
    const token = ++this._token;
    return { token, query, signal: controller.signal };
  }

  retry(): ActiveSearchRequest | null {
    if (!this._activeQuery) return null;
    return this.begin(this._activeQuery);
  }

  cancel(): void {
    this._token++;
    this._controller?.abort();
    this._controller = null;
  }

  isCurrent(token: number, rawQuery: string): boolean {
    return token === this._token
      && normalizeSearchQuery(rawQuery) === this._activeQuery
      && !(this._controller?.signal.aborted ?? true);
  }
}

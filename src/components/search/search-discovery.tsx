"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import { useDestination } from "@/components/delivery/destination";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { useFavorites, type FavoriteFailure } from "@/components/favorites/use-favorites";
import { serverCartResetEvent } from "@/components/identity/api";
import {
  DISCOVERY_DEFAULT_LIMIT,
  DISCOVERY_MAX_LIMIT,
  decodeDiscoveryPage,
  validPrice,
  validPriceRange,
  validSort,
  type DiscoveryItem,
  type DiscoverySort,
} from "@/lib/discovery";
import { favoriteKey, type FavoriteTargetType } from "@/lib/favorites";
import { loadServerCart, type ServerCart } from "@/lib/live-cart";
import {
  isDiscoveryProductEligible,
  productConfigHref,
} from "@/lib/quick-add";
import {
  SEARCH_HISTORY_KEY,
  SearchRequestTracker,
  clearSearchHistory,
  loadSearchHistory,
  normalizeSearchQuery,
  readSearchSnapshot,
  recordSearchQuery,
  removeSearchQuery,
  saveSearchSnapshot,
} from "@/lib/search-history";
import { HomeGlyph } from "../home/home-glyph";
import { DiscoveryQuickAdd } from "./discovery-quick-add";
import { SearchGlyph } from "./search-glyph";
import styles from "./search-discovery.module.css";

type Props = { locale?: "ar" | "en"; theme?: "light" | "dark"; cartEnabled?: boolean };
type Origin = "categories" | "categories-empty";
type Coverage = "serviceable" | "all";

const searchMaxLength = 80;
const historyChangeEvent = "bloombite-search-history-change";

function subscribeHistory(onChange: () => void) {
  window.addEventListener(historyChangeEvent, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(historyChangeEvent, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function historySnapshot(): string {
  try {
    return window.localStorage.getItem(SEARCH_HISTORY_KEY) ?? "";
  } catch {
    return "";
  }
}

function notifyHistoryChange() {
  try {
    window.dispatchEvent(new Event(historyChangeEvent));
  } catch {
    // Non-browser environment.
  }
}

const suggested = [
  { ar: "بيتزا", en: "Pizza" },
  { ar: "برجر", en: "Burger" },
  { ar: "باستا", en: "Pasta" },
  { ar: "رامن", en: "Ramen" },
] as const;

type Filters = {
  minPrice: string;
  maxPrice: string;
  sort: DiscoverySort;
  coverage: Coverage;
};

function readOrigin(value: string | null): Origin | undefined {
  return value === "categories" || value === "categories-empty" ? value : undefined;
}

function readSort(value: string | null): DiscoverySort {
  return validSort(value) ? value : "relevance";
}

function readCoverage(value: string | null): Coverage {
  return value === "all" ? "all" : "serviceable";
}

function readPrice(value: string | null): string {
  const trimmed = (value ?? "").trim();
  return trimmed && validPrice(trimmed) ? trimmed : "";
}

function resultAnchorId(item: DiscoveryItem): string {
  return `result-${item.type}-${item.id.toLowerCase()}`;
}

function searchHref(root: string, query: string, origin?: Origin, filters?: Partial<Filters>) {
  const params = new URLSearchParams();
  const q = normalizeSearchQuery(query);
  if (q) params.set("q", q);
  if (origin) params.set("from", origin);
  if (filters?.minPrice) params.set("min_price", filters.minPrice);
  if (filters?.maxPrice) params.set("max_price", filters.maxPrice);
  if (filters?.sort && filters.sort !== "relevance") params.set("sort", filters.sort);
  if (filters?.coverage === "all") params.set("coverage", "all");
  return `${root}/search${params.size ? `?${params}` : ""}`;
}

type CardProps = {
  item: DiscoveryItem;
  locale: "ar" | "en";
  root: string;
  cartEnabled: boolean;
  sessionMode: "loading" | "guest" | "customer";
  serverCart: ServerCart | null;
  onServerCartChange: (cart: ServerCart) => void;
  saved: boolean;
  authenticated: boolean;
  favoriteBusy: boolean;
  favoriteFailure?: FavoriteFailure;
  returnTo: string;
  onToggleFavorite: (targetType: FavoriteTargetType, targetId: string) => Promise<"ok" | "unauthenticated" | "failed">;
  onClearFavoriteFailure: (targetType: FavoriteTargetType, targetId: string) => void;
  onBeforeNavigate: () => void;
};

function Card({
  item,
  locale,
  root,
  cartEnabled,
  sessionMode,
  serverCart,
  onServerCartChange,
  saved,
  authenticated,
  favoriteBusy,
  favoriteFailure,
  returnTo,
  onToggleFavorite,
  onClearFavoriteFailure,
  onBeforeNavigate,
}: CardProps) {
  const en = locale === "en";
  const name = item.name[locale];
  const anchorId = resultAnchorId(item);
  const href = item.type === "restaurant"
    ? `${root}/restaurants/${item.slug}`
    : `${root}/restaurants/${item.restaurant.slug}?dish=${item.id}`;
  const action = item.type === "restaurant"
    ? (en ? "View menu" : "عرض القائمة")
    : (en ? "View dish" : "عرض الطبق");
  const restaurantName = item.type === "product" ? item.restaurant.name[locale] : null;
  const statuses = [
    !item.availability.open && (en ? "Restaurant closed" : "المطعم مغلق"),
    item.availability.paused && (en ? "Ordering paused" : "الطلبات متوقفة مؤقتًا"),
    item.type === "product" && !item.availability.in_stock && (en ? "Sold out" : "نفد المخزون"),
  ].filter((label): label is string => Boolean(label));
  const label = [restaurantName, name, ...statuses, action].filter(Boolean).join(en ? ", " : "، ");
  const canCheckQuickAdd = cartEnabled && isDiscoveryProductEligible(item);

  return (
    <li id={anchorId} className={styles.cardItem}>
      <Link
        className={styles.card}
        href={href}
        prefetch={false}
        aria-label={label}
        onClick={onBeforeNavigate}
      >
        <div className={styles.photo}>
          <CatalogImage className={styles.image} src={item.image_url} alt="" />
        </div>
        <div className={styles.cardCopy}>
          {restaurantName && <span className={styles.restaurantName}>{restaurantName}</span>}
          <h3>{name}</h3>
          <p>{item.description[locale]}</p>
          {item.type === "product" && (
            <bdi className={styles.price} dir="ltr">{item.price.amount} {item.price.currency}</bdi>
          )}
          {statuses.length > 0 && (
            <div className={styles.badges}>
              {statuses.map(status => <span key={status} className={styles.badge}>{status}</span>)}
            </div>
          )}
        </div>
        <span className={styles.cardAction}>{action}</span>
      </Link>
      <div className={styles.cardTools}>
        <FavoriteButton
          targetType={item.type}
          targetId={item.id}
          label={name}
          en={en}
          root={root}
          saved={saved}
          authenticated={authenticated}
          busy={favoriteBusy}
          failure={favoriteFailure}
          returnTo={returnTo}
          onToggle={onToggleFavorite}
          onClearFailure={onClearFavoriteFailure}
        />
        {canCheckQuickAdd && item.requires_choices === false && (
          <DiscoveryQuickAdd
            item={item}
            locale={locale}
            root={root}
            cartEnabled={cartEnabled}
            sessionMode={sessionMode}
            serverCart={serverCart}
            onServerCartChange={onServerCartChange}
            onConfigureNavigate={target => {
              onBeforeNavigate();
              window.location.assign(target);
            }}
          />
        )}
        {canCheckQuickAdd && item.requires_choices === true && (
          <Link
            className={styles.configureLink}
            href={productConfigHref(root, item)}
            prefetch={false}
            onClick={onBeforeNavigate}
          >
            {en ? "Choose options" : "اختر الخيارات"}
          </Link>
        )}
      </div>
    </li>
  );
}

type State = {
  key: string;
  offset: number;
  attempt: number;
  status: "ok" | "failed" | "load_more_failed";
  items: DiscoveryItem[];
  total: number;
  hasMore: boolean;
};

type SearchContentProps = Props & {
  query: string;
  origin?: Origin;
  filters: Filters;
};

function mergeUnique(existing: DiscoveryItem[], incoming: DiscoveryItem[]): DiscoveryItem[] {
  const seen = new Set(existing.map(item => `${item.type}:${item.id.toLowerCase()}`));
  const merged = [...existing];
  for (const item of incoming) {
    const key = `${item.type}:${item.id.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

function SearchContent({
  locale = "ar",
  theme = "light",
  cartEnabled = true,
  query,
  origin,
  filters,
}: SearchContentProps) {
  const en = locale === "en";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : (theme === "dark" ? "/ar/dark" : "");
  const prompt = en ? "Search by dish or restaurant" : "ابحث عن وجبة أو مطعم";
  const searchLabel = en ? "Search" : "بحث";
  const { selection, loading: destinationLoading } = useDestination();
  const hasLocation = Boolean(selection?.latitude && selection?.longitude);
  const point = useMemo(
    () => (hasLocation ? { latitude: selection!.latitude, longitude: selection!.longitude } : undefined),
    [hasLocation, selection],
  );
  const usePoint = filters.coverage === "serviceable" && hasLocation;
  const latitude = usePoint ? selection!.latitude : "";
  const longitude = usePoint ? selection!.longitude : "";
  const pointKey = usePoint ? `${latitude},${longitude}` : "all";
  const filterKey = `${filters.minPrice}|${filters.maxPrice}|${filters.sort}|${filters.coverage}`;
  const requestKey = `${query}::${pointKey}::${filterKey}`;
  const snapshotFilters = useMemo(
    () => ({
      minPrice: filters.minPrice,
      maxPrice: filters.maxPrice,
      sort: filters.sort,
      coverage: filters.coverage,
    }),
    [filters.minPrice, filters.maxPrice, filters.sort, filters.coverage],
  );

  const favorites = useFavorites(point);
  const sessionMode: "loading" | "guest" | "customer" = favorites.loading
    ? "loading"
    : favorites.authenticated
      ? "customer"
      : "guest";

  const router = useRouter();
  const backHref = origin ? `${root}/categories${origin === "categories-empty" ? "?from=no-results" : ""}` : root || "/";
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const trackerRef = useRef<SearchRequestTracker | null>(null);
  const pendingScrollRef = useRef<number | null>(null);
  const restoredForKeyRef = useRef<{ key: string; offset: number } | null>(null);
  const hashScrolledRef = useRef<string | null>(null);

  const [attempt, setAttempt] = useState(0);
  const [pageState, setPageState] = useState<{ key: string; offset: number }>({ key: requestKey, offset: 0 });
  const [state, setState] = useState<State>();
  const rawHistory = useSyncExternalStore(subscribeHistory, historySnapshot, () => "");
  const history = useMemo(() => (rawHistory ? loadSearchHistory() : []), [rawHistory]);
  const [serverCartState, setServerCart] = useState<ServerCart | null>(null);
  const serverCart = cartEnabled && favorites.authenticated ? serverCartState : null;
  const [priceForm, setPriceForm] = useState<{
    key: string;
    min: string;
    max: string;
    error: boolean;
  }>({ key: `${filters.minPrice}|${filters.maxPrice}`, min: filters.minPrice, max: filters.maxPrice, error: false });

  const priceKey = `${filters.minPrice}|${filters.maxPrice}`;
  const draftMin = priceForm.key === priceKey ? priceForm.min : filters.minPrice;
  const draftMax = priceForm.key === priceKey ? priceForm.max : filters.maxPrice;
  const priceError = priceForm.key === priceKey ? priceForm.error : false;

  const effectiveOffset = pageState.key === requestKey ? pageState.offset : 0;
  const current = state && state.key === requestKey ? state : undefined;
  const currentMatchesRequest = current && current.offset === effectiveOffset && current.attempt === attempt;
  const loading = Boolean(query) && (
    destinationLoading || (effectiveOffset === 0 ? !currentMatchesRequest : !current)
  );
  const loadingMore = Boolean(query) && !loading && effectiveOffset > 0 && !currentMatchesRequest;
  const failed = Boolean(currentMatchesRequest && current.status === "failed");
  const loadMoreFailed = Boolean(currentMatchesRequest && current.status === "load_more_failed");
  const results = useMemo(() => current?.items ?? [], [current]);
  const total = current?.total ?? 0;
  const hasMore = current?.hasMore ?? false;
  const hasActiveFilters = Boolean(
    filters.minPrice || filters.maxPrice || filters.sort !== "relevance" || filters.coverage === "all",
  );

  // Record non-empty searches in device-local history.
  useEffect(() => {
    if (!query) return;
    recordSearchQuery(query);
    notifyHistoryChange();
  }, [query]);

  // Keep authenticated server cart in sync for quick-add and reset on logout.
  useEffect(() => {
    if (!cartEnabled || !favorites.authenticated) return;
    let active = true;
    loadServerCart()
      .then(cart => {
        if (active) setServerCart(cart);
      })
      .catch(() => {
        // Quick-add will retry loading when triggered.
      });
    return () => {
      active = false;
    };
  }, [cartEnabled, favorites.authenticated]);

  useEffect(() => {
    const onReset = () => setServerCart(null);
    window.addEventListener(serverCartResetEvent, onReset);
    return () => window.removeEventListener(serverCartResetEvent, onReset);
  }, []);

  // Execute fresh discovery search with request cancellation and race protection.
  useEffect(() => {
    if (!query || destinationLoading) return;
    if (!trackerRef.current) trackerRef.current = new SearchRequestTracker();
    const tracker = trackerRef.current;
    const req = tracker.begin(query);

    const isInitialPage = effectiveOffset === 0;
    const fetchOffset = effectiveOffset;
    let fetchLimit = DISCOVERY_DEFAULT_LIMIT;

    if (isInitialPage) {
      if (restoredForKeyRef.current?.key !== requestKey) {
        const snapshot = readSearchSnapshot({ query, point: pointKey, filters: snapshotFilters });
        if (snapshot) {
          restoredForKeyRef.current = { key: requestKey, offset: snapshot.offset };
          pendingScrollRef.current = snapshot.scrollTop;
        } else {
          restoredForKeyRef.current = { key: requestKey, offset: 0 };
        }
      }
      if (restoredForKeyRef.current.offset > 0) {
        fetchLimit = Math.min(restoredForKeyRef.current.offset + DISCOVERY_DEFAULT_LIMIT, DISCOVERY_MAX_LIMIT);
      }
    }

    const params = new URLSearchParams({
      q: query,
      limit: String(fetchLimit),
      offset: String(fetchOffset),
    });
    if (latitude && longitude) {
      params.set("latitude", latitude);
      params.set("longitude", longitude);
    }
    if (filters.minPrice) params.set("min_price", filters.minPrice);
    if (filters.maxPrice) params.set("max_price", filters.maxPrice);
    if (filters.sort !== "relevance") params.set("sort", filters.sort);

    fetch(`/api/discovery?${params}`, { cache: "no-store", signal: req.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Discovery request failed");
        const page = decodeDiscoveryPage(await response.json());
        if (!page) throw new Error("Invalid discovery response");
        return page;
      })
      .then(page => {
        if (!tracker.isCurrent(req.token, req.query)) return;
        setState(prev => {
          const items = !isInitialPage && prev && prev.key === requestKey
            ? mergeUnique(prev.items, page.items)
            : page.items;
          return {
            key: requestKey,
            offset: effectiveOffset,
            attempt,
            status: "ok",
            items,
            total: page.total,
            hasMore: page.has_more,
          };
        });
      })
      .catch(() => {
        if (!tracker.isCurrent(req.token, req.query)) return;
        setState(prev => {
          if (!isInitialPage && prev && prev.key === requestKey) {
            return { ...prev, offset: effectiveOffset, attempt, status: "load_more_failed" };
          }
          return {
            key: requestKey,
            offset: effectiveOffset,
            attempt,
            status: "failed",
            items: [],
            total: 0,
            hasMore: false,
          };
        });
      });

    return () => {
      tracker.cancel();
    };
  }, [
    query,
    latitude,
    longitude,
    filters.minPrice,
    filters.maxPrice,
    filters.sort,
    effectiveOffset,
    attempt,
    destinationLoading,
    requestKey,
    pointKey,
    snapshotFilters,
  ]);


  // Restore scroll position or item anchor hash after fresh results render.
  useEffect(() => {
    if (!current || loading || failed) return;
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    if (hash && /^#result-[a-z0-9:_-]+$/i.test(hash) && hashScrolledRef.current !== hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        hashScrolledRef.current = hash;
        pendingScrollRef.current = null;
        requestAnimationFrame(() => target.scrollIntoView({ block: "center" }));
        return;
      }
    }
    if (pendingScrollRef.current !== null && scroll.current) {
      const top = pendingScrollRef.current;
      pendingScrollRef.current = null;
      scroll.current.scrollTop = top;
      requestAnimationFrame(() => {
        if (scroll.current) scroll.current.scrollTop = top;
      });
    }
  }, [current, loading, failed, results.length]);

  // Reset scroll to top only for brand-new queries without a restoration snapshot.
  useEffect(() => {
    if (!query) return;
    const hasHash = typeof window !== "undefined" && Boolean(window.location.hash);
    if (!hasHash && pendingScrollRef.current === null && !readSearchSnapshot({ query, point: pointKey, filters: snapshotFilters })) {
      scroll.current?.scrollTo({ top: 0 });
    }
    heading.current?.focus({ preventScroll: true });
  }, [query, pointKey, filterKey, snapshotFilters]);

  const saveCurrentSnapshot = useCallback(() => {
    if (!query) return;
    saveSearchSnapshot({
      query,
      point: pointKey,
      filters: snapshotFilters,
      offset: effectiveOffset,
      scrollTop: scroll.current?.scrollTop ?? 0,
    });
  }, [query, pointKey, snapshotFilters, effectiveOffset]);

  function pushFilters(next: Partial<Filters>, nextQuery = query) {
    pendingScrollRef.current = null;
    restoredForKeyRef.current = null;
    setPageState({ key: "", offset: 0 });
    router.push(searchHref(root, nextQuery, origin, { ...filters, ...next }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = normalizeSearchQuery(String(new FormData(event.currentTarget).get("q") ?? ""));
    if (term) {
      recordSearchQuery(term);
      notifyHistoryChange();
    }
    if (term === query) {
      if (query) heading.current?.focus({ preventScroll: true });
      return;
    }
    pushFilters(filters, term);
  }

  function applyPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const min = draftMin.trim();
    const max = draftMax.trim();
    if (!validPriceRange(min || undefined, max || undefined)) {
      setPriceForm({ key: priceKey, min: draftMin, max: draftMax, error: true });
      return;
    }
    setPriceForm({ key: priceKey, min, max, error: false });
    pushFilters({ minPrice: min, maxPrice: max });
  }

  function clearFilters() {
    setPriceForm({ key: "|", min: "", max: "", error: false });
    pushFilters({ minPrice: "", maxPrice: "", sort: "relevance", coverage: "serviceable" });
  }

  function handleClearHistory() {
    clearSearchHistory();
    notifyHistoryChange();
  }

  function handleRemoveHistory(term: string) {
    removeSearchQuery(term);
    notifyHistoryChange();
  }

  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme={theme}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <Link href={backHref} className={styles.back} aria-label={origin ? (en ? "Back to categories" : "العودة إلى الأصناف") : (en ? "Back to home" : "العودة إلى الرئيسية")}><SearchGlyph name="back" /></Link>
          <h1>{searchLabel}</h1>
        </div>
        <form className={styles.field} role="search" action={`${root}/search`} onSubmit={submit}>
          {origin && <input type="hidden" name="from" value={origin} />}
          <SearchGlyph name="magnifier" />
          <input key={query} type="search" name="q" aria-label={prompt} placeholder={prompt} defaultValue={query} maxLength={searchMaxLength} enterKeyHint="search" autoComplete="off" />
          <button className={styles.submit} type="submit">{searchLabel}</button>
        </form>
      </header>
      <main ref={scroll} className={styles.scroll}>
        <div className={styles.content}>
          <section className={styles.results} aria-labelledby="search-content-title">
            <header className={styles.resultHead}>
              <span className={styles.eyebrow}>{en ? "Published catalog" : "الكتالوج المنشور"}</span>
              <h2 ref={heading} id="search-content-title" tabIndex={-1}>{query
                ? (loading
                  ? (en ? "Searching…" : "جارٍ البحث…")
                  : failed
                    ? (en ? "Search unavailable" : "البحث غير متاح")
                    : results.length ? (en ? "Search results" : "نتائج البحث") : (en ? "No matches" : "ما لقينا نتائج"))
                : (en ? "What are you craving?" : "شو نفسك تاكل؟")}</h2>
              {query ? (
                <div className={styles.queryRow}>
                  <p><bdi>“{query}”</bdi>{!loading && !failed && <span>{en
                    ? `${results.length} of ${total} ${total === 1 ? "match" : "matches"}`
                    : `${results.length} من ${total} نتيجة`}</span>}</p>
                  <Link href={searchHref(root, "", origin, filters)}>{en ? "Clear search" : "مسح البحث"}</Link>
                </div>
              ) : <p>{en ? "Find published dishes and restaurants in Arabic or English." : "دوّر على الوجبات والمطاعم المنشورة بالعربي أو الإنجليزي."}</p>}
            </header>

            <div className={styles.controls} aria-label={en ? "Filters and sorting" : "التصفية والترتيب"}>
              <div className={styles.controlRow}>
                <label className={styles.selectLabel}>
                  <span>{en ? "Sort" : "الترتيب"}</span>
                  <select
                    aria-label={en ? "Sort results" : "ترتيب النتائج"}
                    value={filters.sort}
                    onChange={event => pushFilters({ sort: readSort(event.target.value) })}
                  >
                    <option value="relevance">{en ? "Relevance" : "الأكثر صلة"}</option>
                    <option value="price_asc">{en ? "Price: Low to High" : "السعر: من الأقل للأعلى"}</option>
                    <option value="price_desc">{en ? "Price: High to Low" : "السعر: من الأعلى للأقل"}</option>
                  </select>
                </label>

                <button
                  type="button"
                  className={styles.coverageToggle}
                  aria-pressed={filters.coverage === "all"}
                  onClick={() => pushFilters({
                    coverage: filters.coverage === "serviceable" ? "all" : "serviceable",
                  })}
                >
                  {filters.coverage === "all"
                    ? (en ? "Showing all published areas" : "عرض كل المناطق المنشورة")
                    : hasLocation
                      ? (en ? "Delivering to selected area" : "ضمن منطقة التوصيل المختارة")
                      : (en ? "Broaden coverage (no area selected)" : "كل المناطق (لم تُختر منطقة)")}
                </button>
              </div>

              <form className={styles.priceForm} onSubmit={applyPrice} noValidate>
                <label className={styles.priceField}>
                  <span>{en ? "Min price" : "أقل سعر"}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={draftMin}
                    onChange={event => {
                      setPriceForm({ key: priceKey, min: event.target.value, max: draftMax, error: false });
                    }}
                  />
                </label>
                <label className={styles.priceField}>
                  <span>{en ? "Max price" : "أعلى سعر"}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="100.00"
                    value={draftMax}
                    onChange={event => {
                      setPriceForm({ key: priceKey, min: draftMin, max: event.target.value, error: false });
                    }}
                  />
                </label>
                <button type="submit" className={styles.applyPrice}>{en ? "Apply" : "تطبيق"}</button>
                {hasActiveFilters && (
                  <button type="button" className={styles.clearFilters} onClick={clearFilters}>
                    {en ? "Clear filters" : "مسح الفلاتر"}
                  </button>
                )}
              </form>
              {priceError && (
                <p className={styles.filterError} role="alert">
                  {en
                    ? "Enter valid prices with minimum not greater than maximum."
                    : "أدخل أسعارًا صالحة بحيث لا يزيد الحد الأدنى عن الحد الأعلى."}
                </p>
              )}
            </div>

            {loading && <p className={styles.state} role="status">{en ? "Searching published menus…" : "جارٍ البحث في القوائم المنشورة…"}</p>}
            {failed && (
              <div className={styles.error} role="alert">
                <p>{en ? "Search is unavailable right now." : "البحث غير متاح حاليًا."}</p>
                <button type="button" className={styles.retry} onClick={() => setAttempt(value => value + 1)}>{en ? "Try again" : "حاول مجددًا"}</button>
              </div>
            )}
            {current && !loading && !failed && results.length > 0 && (
              <>
                <ul className={styles.cards}>
                  {results.map(item => {
                    const favKey = favoriteKey(item.type, item.id);
                    const anchorId = resultAnchorId(item);
                    const returnTo = `${searchHref("", query, origin, filters)}#${anchorId}`;
                    return (
                      <Card
                        key={favKey}
                        item={item}
                        locale={locale}
                        root={root}
                        cartEnabled={cartEnabled}
                        sessionMode={sessionMode}
                        serverCart={serverCart}
                        onServerCartChange={setServerCart}
                        saved={favorites.savedKeys.has(favKey)}
                        authenticated={favorites.authenticated}
                        favoriteBusy={Boolean(favorites.busyKeys[favKey])}
                        favoriteFailure={favorites.failedWrites[favKey]}
                        returnTo={returnTo}
                        onToggleFavorite={favorites.toggle}
                        onClearFavoriteFailure={favorites.clearFailure}
                        onBeforeNavigate={saveCurrentSnapshot}
                      />
                    );
                  })}
                </ul>
                {hasMore && (
                  <div className={styles.pagination}>
                    {loadMoreFailed && (
                      <p className={styles.filterError} role="alert">
                        {en ? "Could not load more results." : "تعذّر تحميل المزيد من النتائج."}
                      </p>
                    )}
                    <button
                      type="button"
                      className={styles.loadMore}
                      disabled={loadingMore}
                      onClick={() => {
                        if (loadMoreFailed) {
                          setAttempt(value => value + 1);
                        } else {
                          setPageState({ key: requestKey, offset: results.length });
                        }
                      }}
                    >
                      {loadingMore
                        ? (en ? "Loading more…" : "جارٍ تحميل المزيد…")
                        : (en ? `Load more (${results.length} of ${total})` : `عرض المزيد (${results.length} من ${total})`)}
                    </button>
                  </div>
                )}
              </>
            )}
            {current && !loading && !failed && !results.length && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{hasActiveFilters
                ? (en ? "No results match these filters. Try adjusting price or broadening delivery coverage." : "ما في نتائج مطابقة للفلاتر الحالية. جرّب تعديل السعر أو توسيع نطاق التوصيل.")
                : (en ? "Try a different dish or restaurant name, or pick one of the suggested searches." : "جرّب اسم وجبة أو مطعم ثاني، أو اختار من الاقتراحات.")}</p>
            </div>}
            {!query && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{en ? "Search in Arabic or English." : "بتقدر تبحث بالعربي أو بالإنجليزي."}</p>
            </div>}
          </section>
          <aside className={styles.suggestions} aria-labelledby="search-suggestions-title">
            {history.length > 0 && (
              <section className={styles.history} aria-labelledby="search-history-title">
                <div className={styles.historyHead}>
                  <h2 id="search-history-title">{en ? "Recent searches" : "عمليات البحث الأخيرة"}</h2>
                  <button type="button" className={styles.clearHistory} onClick={handleClearHistory}>
                    {en ? "Clear all" : "مسح الكل"}
                  </button>
                </div>
                <ul className={styles.historyList}>
                  {history.map(term => (
                    <li key={term} className={styles.historyItem}>
                      <Link href={searchHref(root, term, origin, filters)}>
                        <bdi>{term}</bdi>
                      </Link>
                      <button
                        type="button"
                        className={styles.removeHistory}
                        aria-label={en ? `Remove ${term}` : `إزالة ${term}`}
                        onClick={() => handleRemoveHistory(term)}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <h2 id="search-suggestions-title">{en ? "Try searching for" : "جرّب تبحث عن"}</h2>
            <ul>{suggested.map(item => (
              <li key={item.en}><Link href={searchHref(root, item[locale], origin, filters)}>
                <span>{item[locale]}</span><HomeGlyph name="back" />
              </Link></li>
            ))}</ul>
            <Link className={styles.browse} href={`${root}/categories`}>{en ? "Browse all categories" : "تصفّح كل الأصناف"}<HomeGlyph name="back" /></Link>
          </aside>
        </div>
      </main>
    </div>
  );
}

const defaultFilters: Filters = {
  minPrice: "",
  maxPrice: "",
  sort: "relevance",
  coverage: "serviceable",
};

function SearchFromUrl(props: Props) {
  const params = useSearchParams();
  const minPrice = readPrice(params.get("min_price"));
  const maxPrice = readPrice(params.get("max_price"));
  const validRange = validPriceRange(minPrice || undefined, maxPrice || undefined);
  const filters: Filters = {
    minPrice: validRange ? minPrice : "",
    maxPrice: validRange ? maxPrice : "",
    sort: readSort(params.get("sort")),
    coverage: readCoverage(params.get("coverage")),
  };
  return (
    <SearchContent
      {...props}
      query={normalizeSearchQuery(params.get("q"))}
      origin={readOrigin(params.get("from"))}
      filters={filters}
    />
  );
}

export function SearchDiscovery(props: Props) {
  return (
    <Suspense fallback={<SearchContent {...props} query="" filters={defaultFilters} />}>
      <SearchFromUrl {...props} />
    </Suspense>
  );
}

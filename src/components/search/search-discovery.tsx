"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import { useDestination } from "@/components/delivery/destination";
import { decodeDiscovery, type DiscoveryItem } from "@/lib/discovery";
import { HomeGlyph } from "../home/home-glyph";
import { SearchGlyph } from "./search-glyph";
import styles from "./search-discovery.module.css";

type Props = { locale?: "ar" | "en"; theme?: "light" | "dark" };
type Origin = "categories" | "categories-empty";

const searchMaxLength = 80;

const suggested = [
  { ar: "بيتزا", en: "Pizza" },
  { ar: "برجر", en: "Burger" },
  { ar: "باستا", en: "Pasta" },
  { ar: "رامن", en: "Ramen" },
] as const;

function cleanSearchTerm(value: string | null) {
  return (value ?? "").replace(/\s+/gu, " ").trim().slice(0, searchMaxLength).trim();
}

function readOrigin(value: string | null): Origin | undefined {
  return value === "categories" || value === "categories-empty" ? value : undefined;
}

function searchHref(root: string, query: string, origin?: Origin) {
  const params = new URLSearchParams();
  const q = cleanSearchTerm(query);
  if (q) params.set("q", q);
  if (origin) params.set("from", origin);
  return `${root}/search${params.size ? `?${params}` : ""}`;
}

function Card({ item, locale, root }: { item: DiscoveryItem; locale: "ar" | "en"; root: string }) {
  const en = locale === "en";
  const name = item.name[locale];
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
  return (
    <li>
      <Link className={styles.card} href={href} prefetch={false} aria-label={label}>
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
    </li>
  );
}

type State = {
  query: string;
  point: string;
  attempt: number;
  status: "loading" | "ok" | "failed";
  items?: DiscoveryItem[];
};

function SearchContent({ locale = "ar", theme = "light", query, origin }: Props & { query: string; origin?: Origin }) {
  const en = locale === "en";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : (theme === "dark" ? "/ar/dark" : "");
  const prompt = en ? "Search by dish or restaurant" : "ابحث عن وجبة أو مطعم";
  const searchLabel = en ? "Search" : "بحث";
  const { selection, loading: destinationLoading } = useDestination();
  const latitude = selection?.latitude ?? "";
  const longitude = selection?.longitude ?? "";
  const point = latitude && longitude ? `${latitude},${longitude}` : "";
  const router = useRouter();
  const backHref = origin ? `${root}/categories${origin === "categories-empty" ? "?from=no-results" : ""}` : root || "/";
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>();

  const current = state && state.query === query && state.point === point && state.attempt === attempt
    ? state : undefined;
  const loading = Boolean(query) && (destinationLoading || !current || current.status === "loading");
  const failed = current?.status === "failed";
  const results = current?.status === "ok" ? current.items ?? [] : [];

  useEffect(() => {
    if (!query || destinationLoading) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query });
    if (latitude && longitude) {
      params.set("latitude", latitude);
      params.set("longitude", longitude);
    }
    fetch(`/api/discovery?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Discovery request failed");
        const items = decodeDiscovery(await response.json());
        if (!items) throw new Error("Invalid discovery response");
        return items;
      })
      .then(items => {
        if (controller.signal.aborted) return;
        setState({ query, point, attempt, status: "ok", items });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setState({ query, point, attempt, status: "failed" });
      });
    return () => controller.abort();
  }, [query, latitude, longitude, point, attempt, destinationLoading]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = cleanSearchTerm(String(new FormData(event.currentTarget).get("q") ?? ""));
    if (term === query) {
      if (query) heading.current?.focus({ preventScroll: true });
      return;
    }
    router.push(searchHref(root, term, origin));
  }

  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    if (query) heading.current?.focus({ preventScroll: true });
  }, [query]);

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
                    ? `${results.length} ${results.length === 1 ? "match" : "matches"}`
                    : `عدد النتائج: ${results.length}`}</span>}</p>
                  <Link href={searchHref(root, "", origin)}>{en ? "Clear search" : "مسح البحث"}</Link>
                </div>
              ) : <p>{en ? "Find published dishes and restaurants in Arabic or English." : "دوّر على الوجبات والمطاعم المنشورة بالعربي أو الإنجليزي."}</p>}
            </header>
            {loading && <p className={styles.state} role="status">{en ? "Searching published menus…" : "جارٍ البحث في القوائم المنشورة…"}</p>}
            {failed && (
              <div className={styles.error} role="alert">
                <p>{en ? "Search is unavailable right now." : "البحث غير متاح حاليًا."}</p>
                <button type="button" className={styles.retry} onClick={() => setAttempt(value => value + 1)}>{en ? "Try again" : "حاول مجددًا"}</button>
              </div>
            )}
            {current?.status === "ok" && results.length > 0 && <ul className={styles.cards}>
              {results.map(item => <Card key={`${item.type}:${item.id}`} item={item} locale={locale} root={root} />)}
            </ul>}
            {current?.status === "ok" && !results.length && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{en ? "Try a different dish or restaurant name, or pick one of the suggested searches." : "جرّب اسم وجبة أو مطعم ثاني، أو اختار من الاقتراحات."}</p>
            </div>}
            {!query && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{en ? "Search in Arabic or English." : "بتقدر تبحث بالعربي أو بالإنجليزي."}</p>
            </div>}
          </section>
          <aside className={styles.suggestions} aria-labelledby="search-suggestions-title">
            <h2 id="search-suggestions-title">{en ? "Try searching for" : "جرّب تبحث عن"}</h2>
            <ul>{suggested.map(item => (
              <li key={item.en}><Link href={searchHref(root, item[locale], origin)}>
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

function SearchFromUrl(props: Props) {
  const params = useSearchParams();
  return <SearchContent {...props} query={cleanSearchTerm(params.get("q"))} origin={readOrigin(params.get("from"))} />;
}

export function SearchDiscovery(props: Props) {
  return <Suspense fallback={<SearchContent {...props} query="" />}><SearchFromUrl {...props} /></Suspense>;
}

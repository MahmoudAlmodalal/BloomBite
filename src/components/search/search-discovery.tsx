"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { addDemoQuickPick } from "@/lib/demo-cart";
import { cleanSearchTerm, demoSearchHref, findDemoItems, readDemoSearchOrigin, searchCatalog, searchMaxLength, type DemoSearchOrigin } from "@/lib/demo-search";
import { HomeGlyph } from "../home/home-glyph";
import { SearchGlyph } from "./search-glyph";
import styles from "./search-discovery.module.css";

type Props = { locale?: "ar" | "en"; theme?: "light" | "dark" };

const suggested = [
  { id: "margherita", label: { ar: "بيتزا", en: "Pizza" } },
  { id: "burger", label: { ar: "برجر", en: "Burger" } },
  { id: "pasta", label: { ar: "باستا", en: "Pasta" } },
  { id: "samboro", label: { ar: "رامن", en: "Ramen" } },
] as const;

function SearchContent({ locale = "ar", theme = "light", query, origin }: Props & { query: string; origin?: DemoSearchOrigin }) {
  const en = locale === "en";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : (theme === "dark" ? "/ar/dark" : "");
  const prompt = en ? "Search by dish or restaurant" : "ابحث عن وجبة أو مطعم";
  const searchLabel = en ? "Search" : "بحث";
  const results = query ? findDemoItems(query) : [];
  const router = useRouter();
  const backHref = origin ? `${root}/categories${origin === "categories-empty" ? "?from=no-results" : ""}` : root || "/";
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const [feedback, setFeedback] = useState<{ query: string; item: string; count: number }>();
  const currentFeedback = feedback?.query === query ? feedback : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = cleanSearchTerm(String(new FormData(event.currentTarget).get("q") ?? ""));
    if (term === query) {
      if (query) heading.current?.focus({ preventScroll: true });
      return;
    }
    router.push(demoSearchHref(root, term, origin));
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
              <span className={styles.eyebrow}>{en ? "Demo catalog" : "قائمة تجريبية"}</span>
              <h2 ref={heading} id="search-content-title" tabIndex={-1}>{query
                ? (results.length ? (en ? "Search results" : "نتائج البحث") : (en ? "No matches" : "ما لقينا نتائج"))
                : (en ? "What are you craving?" : "شو نفسك تاكل؟")}</h2>
              {query ? (
                <div className={styles.queryRow}>
                  <p><bdi>“{query}”</bdi><span>{en ? `${results.length} ${results.length === 1 ? "match" : "matches"}` : `عدد النتائج: ${results.length}`}</span></p>
                  <Link href={demoSearchHref(root, "", origin)}>{en ? "Clear search" : "مسح البحث"}</Link>
                </div>
              ) : <p>{en ? "Find dishes and restaurants available in this preview." : "دوّر على الوجبات والمطاعم الموجودة بهالمعاينة."}</p>}
            </header>
            {query && results.length > 0 && <ul className={styles.cards}>
              {results.map((item) => {
                const name = item.name[locale];
                const action = item.action;
                const href = action.type === "details" ? `${root}${action.page}?${new URLSearchParams({ from: "search-query", q: query, ...(origin ? { origin } : {}) })}` : undefined;
                return <li key={item.id} className={styles.card}>
                  <div className={styles.photo}><Image src={item.photo} fill sizes="(min-width: 900px) 130px, 90px" alt="" /></div>
                  <div className={styles.cardCopy}>
                    <h3>{name}</h3>
                    {item.description[locale] && <p>{item.description[locale]}</p>}
                    {item.unitPrice && <bdi className={styles.price} dir="ltr">₪{item.unitPrice.toFixed(2)}</bdi>}
                  </div>
                  {href && <Link className={styles.cardAction} href={href} aria-label={`${en ? "View details" : "عرض التفاصيل"}: ${name}`}>{en ? "View details" : "عرض التفاصيل"}</Link>}
                  {action.type === "quick-add" && <button className={styles.cardAction} type="button" aria-label={`${en ? "Add to cart" : "أضف إلى السلة"}: ${name}`} onClick={() => setFeedback({ query, item: name, count: addDemoQuickPick(action.id, locale, theme) })}>{en ? "Add to cart" : "أضف إلى السلة"}</button>}
                  {action.type === "preview" && <span className={styles.preview}>{en ? "Preview only" : "للمعاينة فقط"}</span>}
                </li>;
              })}
            </ul>}
            {query && !results.length && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{en ? "Try a different dish or restaurant name, or pick one of the suggested searches." : "جرّب اسم وجبة أو مطعم ثاني، أو اختار من الاقتراحات."}</p>
            </div>}
            {!query && <div className={styles.empty}>
              <span aria-hidden="true"><SearchGlyph name="magnifier" /></span>
              <p>{en ? "Search in Arabic or English." : "بتقدر تبحث بالعربي أو بالإنجليزي."}</p>
            </div>}
            <div className={styles.feedback} data-active={Boolean(currentFeedback)}>
              <p role="status">{currentFeedback && (en ? `${currentFeedback.item} added · Cart (${currentFeedback.count})` : `تمت إضافة ${currentFeedback.item} · السلة (${currentFeedback.count})`)}</p>
              {currentFeedback && <Link href={`${root}/cart`}>{en ? "View cart" : "عرض السلة"}</Link>}
            </div>
          </section>
          <aside className={styles.suggestions} aria-labelledby="search-suggestions-title">
            <h2 id="search-suggestions-title">{en ? "Try searching for" : "جرّب تبحث عن"}</h2>
            <ul>{suggested.map(({ id, label }) => {
              const item = searchCatalog.find((entry) => entry.id === id)!;
              return <li key={id}><Link href={demoSearchHref(root, label[locale], origin)}>
                <span className={styles.suggestionPhoto}><Image src={item.photo} fill sizes="44px" alt="" /></span>
                <span>{label[locale]}</span><HomeGlyph name="back" />
              </Link></li>;
            })}</ul>
            <Link className={styles.browse} href={`${root}/categories`}>{en ? "Browse all categories" : "تصفّح كل الأصناف"}<HomeGlyph name="back" /></Link>
          </aside>
        </div>
      </main>
    </div>
  );
}

function SearchFromUrl(props: Props) {
  const params = useSearchParams();
  return <SearchContent {...props} query={cleanSearchTerm(params.get("q"))} origin={readDemoSearchOrigin(params.get("from"))} />;
}

export function SearchDiscovery(props: Props) {
  return <Suspense fallback={<SearchContent {...props} query="" />}><SearchFromUrl {...props} /></Suspense>;
}

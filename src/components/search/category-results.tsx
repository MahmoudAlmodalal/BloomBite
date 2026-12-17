"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { defaultPizzaFilters, filterPizzas, pizzaFilterParams, readPizzaFilters, type PizzaFilters } from "@/lib/demo-pizza-filters";
import { resultCards, resultCardsEnglish } from "@/lib/demo-pizza-results";
import { cleanSearchTerm, findDemoItems, searchMaxLength } from "@/lib/demo-search";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { FiltersSheet, pizzaSortLabel } from "./filters-sheet";
import { ResultsCard } from "./results-card";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

type Props = { locale?: "ar" | "en"; theme?: "light" | "dark" };

function ResultsContent({ locale = "ar", theme = "light", from, initialQuery = "", initialFilters = defaultPizzaFilters }: Props & {
  from?: string | null;
  initialQuery?: string;
  initialFilters?: PizzaFilters;
}) {
  const en = locale === "en";
  const dark = theme === "dark";
  const root = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const prompt = en ? "Search pizza..." : "ابحث عن بيتزا...";
  const backHref = from === "search" ? `${root}/search` : from === "categories-empty" ? `${root}/categories?from=no-results` : from === "categories" ? `${root}/categories` : (root || "/");
  const productOrigin = from === "search" ? "category-search" : from === "categories-empty" ? "category-categories-empty" : from === "categories" ? "category-categories" : "category";
  const dialog = useRef<HTMLDialogElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [filters, setFilters] = useState(initialFilters);
  const [draft, setDraft] = useState(initialFilters);
  const term = cleanSearchTerm(query);
  const matches = term ? new Set(findDemoItems(term).map((item) => item.id)) : null;
  const catalog = (en ? resultCardsEnglish : resultCards).filter((card) => !matches || matches.has(card.kind));
  const visible = filterPizzas(catalog, filters);
  const pendingCount = filterPizzas(catalog, draft).length;
  const productParams = pizzaFilterParams(filters, term);
  productParams.set("from", productOrigin);
  const hasFilters = Boolean(filters.price || filters.rating !== "all" || filters.sort !== "default");
  const activeFilters = Number(Boolean(filters.price)) + Number(filters.rating !== "all");

  function openFilters() {
    setDraft(filters);
    dialog.current?.showModal();
    if (dialog.current) dialog.current.scrollTop = 0;
  }

  function applyFilters() {
    setFilters(draft);
    dialog.current?.close();
    window.requestAnimationFrame(() => summary.current?.scrollIntoView({ block: "nearest" }));
  }

  function reset() {
    setQuery("");
    setFilters(defaultPizzaFilters);
  }

  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme={theme}>
      <main className={styles.scroll} tabIndex={0}>
        <header className={styles.hero}>
          <Image src="/bloombite/home/offer-pizza.jpg" alt="" fill preload sizes="(min-width: 768px) 100vw, 390px" />
          <div className={styles.shade} aria-hidden="true" />
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><ResultsGlyph name="signal" /></div>
          <Link className={styles.back} href={backHref} aria-label={en ? "Back" : "رجوع"}><ResultsGlyph name="back" /></Link>
          <div className={styles.heroCopy}><h1>{en ? "Pizza" : "البيتزا"}</h1><p>{en ? "Pizza in the demo catalog" : "البيتزا في القائمة التجريبية"}</p></div>
        </header>
        <div className={styles.content}>
          <div className={styles.searchRow}>
            <div className={styles.search}><ResultsGlyph name="search" /><input type="search" placeholder={prompt} aria-label={prompt} maxLength={searchMaxLength} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
            <button className={styles.filters} type="button" aria-label={en ? "Sort and filter" : "الفلترة والترتيب"} aria-haspopup="dialog" onClick={openFilters}>
              <ResultsGlyph name="filter" />{activeFilters > 0 && <span className={styles.filterCount} aria-hidden="true">{activeFilters}</span>}
            </button>
          </div>
          <div className={styles.sort} ref={summary}>
            <span role="status">{en ? `${visible.length} demo ${visible.length === 1 ? "item" : "items"}` : `نتائج تجريبية: ${visible.length}`}</span>
            <button type="button" onClick={openFilters} aria-haspopup="dialog">{pizzaSortLabel(locale, filters.sort)}<ResultsGlyph name="sort" /></button>
          </div>
          {visible.length ? <ul className={styles.cards}>{visible.map((card) => <li key={card.kind}><ResultsCard locale={locale} card={card} href={card.kind === "margherita" ? `${root}/product?${productParams}` : undefined} /></li>)}</ul> :
            <section className={styles.empty} aria-label={en ? "No matching pizzas" : "لا توجد بيتزا مطابقة"}>
              <h2>{en ? "No matching pizzas" : "لا توجد بيتزا مطابقة"}</h2>
              <p>{en ? "Try a different search or change the filters." : "جرّب عبارة بحث أخرى أو غيّر الفلاتر."}</p>
              {(hasFilters || term) && <button type="button" onClick={reset}>{en ? "Reset search and filters" : "مسح البحث والفلاتر"}</button>}
            </section>}
        </div>
      </main>
      <div className={styles.bottom}><CartAwareHomeNav locale={locale} homeHref={root || "/"} theme={theme} cartHref={`${root}/cart`} /></div>
      <FiltersSheet theme={theme} locale={locale} dialog={dialog} draft={draft} count={pendingCount} onChange={setDraft} onApply={applyFilters} />
    </div>
  );
}

function ResultsFromUrl(props: Props) {
  const params = useSearchParams();
  return <ResultsContent key={params.toString()} {...props} from={params.get("from")} initialQuery={cleanSearchTerm(params.get("q"))} initialFilters={readPizzaFilters(params)} />;
}

export function CategoryResults(props: Props) {
  return <Suspense fallback={<ResultsContent {...props} />}><ResultsFromUrl {...props} /></Suspense>;
}

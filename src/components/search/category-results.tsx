"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { HomeNav } from "../home/home-nav";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { FiltersGlyph } from "./filters-glyph";
import { FiltersSheet } from "./filters-sheet";
import { ResultsCard, resultCards, resultCardsEnglish } from "./results-card";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

const chips = ["الكل", "بيتزا كلاسيك", "بيتزا إيطالية", "بيتزا خاصة", "عروض"];

const enChips = ["All", "Classic pizza", "Italian pizza", "Specialty pizza", "Offers"];
type Locale = "ar" | "en";
type Theme = "light" | "dark";

function ResultsBack({ href, locale }: { href: string; locale: Locale }) {
  return <Link className={styles.back} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}><ResultsGlyph name="back" /></Link>;
}

function ResultsOriginBack({ locale, root }: { locale: Locale; root: string }) {
  const from = useSearchParams().get("from");
  const prefix = root;
  const href = from === "search" ? `${prefix}/search` : from === "categories-empty" ? `${prefix}/categories?from=no-results` : from === "categories" ? `${prefix}/categories` : (prefix || "/");
  return <ResultsBack href={href} locale={locale} />;
}

function Cards({ fromSearch, locale, englishProductHref }: { fromSearch?: boolean; locale: Locale; englishProductHref?: string }) {
  const cards = locale === "en" ? resultCardsEnglish : resultCards;
  return <ul className={styles.cards}>{cards.map((card) => <li key={card.kind}><ResultsCard locale={locale} card={card} fromSearch={fromSearch} englishProductHref={englishProductHref} /></li>)}</ul>;
}

function CardsWithOrigin({ locale, englishProductHref }: { locale: Locale; englishProductHref?: string }) {
  const from = useSearchParams().get("from");
  const productOrigin = from === "search" ? "category-search" :
    from === "categories-empty" ? "category-categories-empty" : from === "categories" ? "category-categories" : "category";
  return <Cards locale={locale} englishProductHref={englishProductHref ? `${englishProductHref}?from=${productOrigin}` : undefined} fromSearch={from === "search"} />;
}

export function CategoryResults({ locale = "ar", englishProductHref, theme = "light" }: { locale?: Locale; englishProductHref?: string; theme?: Theme }) {
  const en = locale === "en";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : "";
  const prompt = en ? "Search pizza..." : "ابحث عن بيتزا...";
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const [showFilters, setShowFilters] = useState(false);
  function applyFilters() {
    dialog.current?.close();
    scroll.current?.scrollTo({ top: 0 });
  }
  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme={theme}>
      <main ref={scroll} className={styles.scroll} tabIndex={0}>
        <header className={styles.hero} data-filter-open={showFilters}>
          <Image src="/bloombite/home/offer-pizza.jpg" alt="" fill priority sizes="390px" />
          <div className={styles.shade} aria-hidden="true" />
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><ResultsGlyph name="signal" /></div>
          <Suspense fallback={<ResultsBack locale={locale} href={root || "/"} />}><ResultsOriginBack locale={locale} root={root} /></Suspense>
          <button className={styles.favorite} type="button" aria-label={en ? "Favorite" : "المفضلة"} disabled><ResultsGlyph name="heart" /></button>
          {showFilters && <span className={styles.filterPizza} aria-hidden="true"><FiltersGlyph name="pizza" /></span>}
          <div className={styles.heroCopy}><h1>{en ? "Pizza" : "البيتزا"}</h1><p>{en ? "A variety of pizzas" : "مجموعة متنوعة من البيتزا"}<br />{en ? "from the best restaurants" : "من أفضل المطاعم"}</p></div>
        </header>
        <div className={styles.content}>
          <div className={styles.searchRow}>
            <div className={styles.search}><ResultsGlyph name="search" /><input type="search" placeholder={prompt} aria-label={prompt} /></div>
            <button className={styles.filters} type="button" aria-label={en ? "Sort and filter" : "الفلترة والترتيب"} aria-haspopup="dialog" onClick={() => { setShowFilters(true); dialog.current?.showModal(); }}><ResultsGlyph name="filter" /></button>
          </div>
          <ul className={styles.chips} aria-label={en ? "Pizza types" : "أنواع البيتزا"} tabIndex={0}>
            {(en ? enChips : chips).map((chip, index) => <li key={chip}><button type="button" aria-pressed={index === 0} disabled>{chip}</button></li>)}
          </ul>
          <div className={styles.sort}><span>{en ? "23 items" : "23 منتج"}</span><button type="button" disabled>{en ? "Most ordered" : "الأكثر طلبًا"}<ResultsGlyph name="sort" /></button></div>
          <Suspense fallback={<Cards locale={locale} englishProductHref={englishProductHref} />}><CardsWithOrigin locale={locale} englishProductHref={englishProductHref} /></Suspense>
        </div>
      </main>
      <div className={styles.bottom}>{en ? <HomeNav locale="en" cartCount={2} homeHref={root} cartHref={theme === "dark" ? "/en/dark/cart" : undefined} /> : <CartAwareHomeNav homeHref="/" />}</div>
      <FiltersSheet theme={theme} locale={locale} dialog={dialog} onClose={() => setShowFilters(false)} onApply={applyFilters} />
    </div>
  );
}

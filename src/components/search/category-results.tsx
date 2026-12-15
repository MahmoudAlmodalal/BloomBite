"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { HomeNav } from "../home/home-nav";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkArResultsGlyph } from "./dark-ar-results-glyph";
import { FiltersGlyph } from "./filters-glyph";
import { FiltersSheet } from "./filters-sheet";
import { ResultsCard, resultCards, resultCardsEnglish } from "./results-card";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

const chips = ["الكل", "بيتزا كلاسيك", "بيتزا إيطالية", "بيتزا خاصة", "عروض"];

const enChips = ["All", "Classic pizza", "Italian pizza", "Specialty pizza", "Offers"];
type Locale = "ar" | "en";
type Theme = "light" | "dark";

function ResultsBack({ href, locale, darkAr, filterOpen }: { href: string; locale: Locale; darkAr?: boolean; filterOpen?: boolean }) {
  return <Link className={styles.back} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}>{darkAr ? <DarkArResultsGlyph name={filterOpen ? "filterBack" : "back"} /> : <ResultsGlyph name="back" />}</Link>;
}

function ResultsOriginBack({ locale, root, darkAr, filterOpen }: { locale: Locale; root: string; darkAr?: boolean; filterOpen?: boolean }) {
  const from = useSearchParams().get("from");
  const prefix = root;
  const href = from === "search" ? `${prefix}/search` : from === "categories-empty" ? `${prefix}/categories?from=no-results` : from === "categories" ? `${prefix}/categories` : (prefix || "/");
  return <ResultsBack href={href} locale={locale} darkAr={darkAr} filterOpen={filterOpen} />;
}

function Cards({ fromSearch, locale, englishProductHref, staticCard }: { fromSearch?: boolean; locale: Locale; englishProductHref?: string; staticCard?: boolean }) {
  const cards = locale === "en" ? resultCardsEnglish : resultCards;
  return <ul className={styles.cards}>{cards.map((card) => <li key={card.kind}><ResultsCard locale={locale} card={card} fromSearch={fromSearch} staticCard={staticCard} englishProductHref={englishProductHref} /></li>)}</ul>;
}

function CardsWithOrigin({ locale, englishProductHref, staticCard }: { locale: Locale; englishProductHref?: string; staticCard?: boolean }) {
  const from = useSearchParams().get("from");
  const productOrigin = from === "search" ? "category-search" :
    from === "categories-empty" ? "category-categories-empty" : from === "categories" ? "category-categories" : "category";
  return <Cards locale={locale} staticCard={staticCard} englishProductHref={englishProductHref ? `${englishProductHref}?from=${productOrigin}` : undefined} fromSearch={from === "search"} />;
}

export function CategoryResults({ locale = "ar", englishProductHref, theme = "light" }: { locale?: Locale; englishProductHref?: string; theme?: Theme }) {
  const en = locale === "en";
  const darkAr = !en && theme === "dark";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : darkAr ? "/ar/dark" : "";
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
          <Suspense fallback={<ResultsBack locale={locale} href={root || "/"} darkAr={darkAr} filterOpen={showFilters} />}><ResultsOriginBack locale={locale} root={root} darkAr={darkAr} filterOpen={showFilters} /></Suspense>
          <button className={styles.favorite} type="button" aria-label={en ? "Favorite" : "المفضلة"} disabled>{darkAr ? <DarkArResultsGlyph name={showFilters ? "filterHeart" : "heart"} /> : <ResultsGlyph name="heart" />}</button>
          {showFilters && <span className={styles.filterPizza} aria-hidden="true">{darkAr ? <DarkArResultsGlyph name="filterPizza" /> : <FiltersGlyph name="pizza" />}</span>}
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
          <Suspense fallback={<Cards locale={locale} staticCard={darkAr} englishProductHref={englishProductHref} />}><CardsWithOrigin locale={locale} staticCard={darkAr} englishProductHref={englishProductHref} /></Suspense>
        </div>
      </main>
      <div className={styles.bottom}>{en ? <HomeNav locale="en" cartCount={2} homeHref={root} cartHref={theme === "dark" ? "/en/dark/cart" : undefined} /> : <CartAwareHomeNav homeHref={root || "/"} theme={theme} cartHref={darkAr ? "/ar/dark/cart" : undefined} />}</div>
      <FiltersSheet theme={theme} locale={locale} dialog={dialog} onClose={() => setShowFilters(false)} onApply={applyFilters} />
    </div>
  );
}

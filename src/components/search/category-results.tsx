"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { FiltersGlyph } from "./filters-glyph";
import { FiltersSheet } from "./filters-sheet";
import { ResultsCard, resultCards } from "./results-card";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

const chips = ["الكل", "بيتزا كلاسيك", "بيتزا إيطالية", "بيتزا خاصة", "عروض"];

function ResultsBack({ href }: { href: string }) {
  return <Link className={styles.back} href={href} aria-label="رجوع"><ResultsGlyph name="back" /></Link>;
}

function ResultsOriginBack() {
  const from = useSearchParams().get("from");
  const href = from === "search" ? "/search" : from === "categories-empty" ? "/categories?from=no-results" : from === "categories" ? "/categories" : "/";
  return <ResultsBack href={href} />;
}

function Cards({ fromSearch }: { fromSearch?: boolean }) {
  return <ul className={styles.cards}>{resultCards.map((card) => <li key={card.kind}><ResultsCard card={card} fromSearch={fromSearch} /></li>)}</ul>;
}

function CardsWithOrigin() {
  return <Cards fromSearch={useSearchParams().get("from") === "search"} />;
}

export function CategoryResults() {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLElement>(null);
  const [showFilters, setShowFilters] = useState(false);
  function applyFilters() {
    dialog.current?.close();
    scroll.current?.scrollTo({ top: 0 });
  }
  return (
    <div className={styles.screen} dir="rtl" lang="ar" data-theme="light">
      <main ref={scroll} className={styles.scroll} tabIndex={0}>
        <header className={styles.hero} data-filter-open={showFilters}>
          <Image src="/bloombite/home/offer-pizza.jpg" alt="" fill priority sizes="390px" />
          <div className={styles.shade} aria-hidden="true" />
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><ResultsGlyph name="signal" /></div>
          <Suspense fallback={<ResultsBack href="/" />}><ResultsOriginBack /></Suspense>
          <button className={styles.favorite} type="button" aria-label="المفضلة" disabled><ResultsGlyph name="heart" /></button>
          {showFilters && <span className={styles.filterPizza} aria-hidden="true"><FiltersGlyph name="pizza" /></span>}
          <div className={styles.heroCopy}><h1>البيتزا</h1><p>مجموعة متنوعة من البيتزا<br />من أفضل المطاعم</p></div>
        </header>
        <div className={styles.content}>
          <div className={styles.searchRow}>
            <div className={styles.search}><ResultsGlyph name="search" /><input type="search" placeholder="ابحث عن بيتزا..." aria-label="ابحث عن بيتزا..." /></div>
            <button className={styles.filters} type="button" aria-label="الفلترة والترتيب" aria-haspopup="dialog" onClick={() => { setShowFilters(true); dialog.current?.showModal(); }}><ResultsGlyph name="filter" /></button>
          </div>
          <ul className={styles.chips} aria-label="أنواع البيتزا" tabIndex={0}>
            {chips.map((chip, index) => <li key={chip}><button type="button" aria-pressed={index === 0} disabled>{chip}</button></li>)}
          </ul>
          <div className={styles.sort}><span>23 منتج</span><button type="button" disabled>الأكثر طلبًا<ResultsGlyph name="sort" /></button></div>
          <Suspense fallback={<Cards />}><CardsWithOrigin /></Suspense>
        </div>
      </main>
      <div className={styles.bottom}><CartAwareHomeNav homeHref="/" /></div>
      <FiltersSheet dialog={dialog} onClose={() => setShowFilters(false)} onApply={applyFilters} />
    </div>
  );
}

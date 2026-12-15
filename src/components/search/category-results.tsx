"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { ResultsCard, resultCards } from "./results-card";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

const chips = ["الكل", "بيتزا كلاسيك", "بيتزا إيطالية", "بيتزا خاصة", "عروض"];

function ResultsBack({ href }: { href: string }) {
  return <Link className={styles.back} href={href} aria-label="رجوع"><ResultsGlyph name="back" /></Link>;
}

function ResultsOriginBack() {
  return <ResultsBack href={useSearchParams().get("from") === "search" ? "/search" : "/"} />;
}

function Cards({ fromSearch }: { fromSearch?: boolean }) {
  return <ul className={styles.cards}>{resultCards.map((card) => <li key={card.kind}><ResultsCard card={card} fromSearch={fromSearch} /></li>)}</ul>;
}

function CardsWithOrigin() {
  return <Cards fromSearch={useSearchParams().get("from") === "search"} />;
}

export function CategoryResults() {
  return (
    <div className={styles.screen} dir="rtl" lang="ar" data-theme="light">
      <main className={styles.scroll} tabIndex={0}>
        <header className={styles.hero}>
          <Image src="/bloombite/home/offer-pizza.jpg" alt="" fill priority sizes="390px" />
          <div className={styles.shade} aria-hidden="true" />
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><ResultsGlyph name="signal" /></div>
          <Suspense fallback={<ResultsBack href="/" />}><ResultsOriginBack /></Suspense>
          <button className={styles.favorite} type="button" aria-label="المفضلة" disabled><ResultsGlyph name="heart" /></button>
          <div className={styles.heroCopy}><h1>البيتزا</h1><p>مجموعة متنوعة من البيتزا<br />من أفضل المطاعم</p></div>
        </header>
        <div className={styles.content}>
          <div className={styles.searchRow}>
            <div className={styles.search}><ResultsGlyph name="search" /><input type="search" placeholder="ابحث عن بيتزا..." aria-label="ابحث عن بيتزا..." /></div>
            <button className={styles.filters} type="button" aria-label="الفلترة والترتيب" disabled><ResultsGlyph name="filter" /></button>
          </div>
          <ul className={styles.chips} aria-label="أنواع البيتزا" tabIndex={0}>
            {chips.map((chip, index) => <li key={chip}><button type="button" aria-pressed={index === 0} disabled>{chip}</button></li>)}
          </ul>
          <div className={styles.sort}><span>23 منتج</span><button type="button" disabled>الأكثر طلبًا<ResultsGlyph name="sort" /></button></div>
          <Suspense fallback={<Cards />}><CardsWithOrigin /></Suspense>
        </div>
      </main>
      <div className={styles.bottom}><CartAwareHomeNav homeHref="/" /></div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { HomeGlyph } from "../home/home-glyph";
import cart from "../checkout/cart.module.css";
import { CategoryBanner, CategoryCards, CategorySources } from "./category-cards";
import { CategoriesGlyph, type CategoriesGlyphName } from "./categories-glyph";
import styles from "./categories.module.css";

const chips = [["الكل", "all"], ["الأكثر طلبًا", "popular"], ["جديد", "new"], ["تصفية", "filter"]] as const satisfies readonly (readonly [string, CategoriesGlyphName])[];

function CategoriesLayout({ fromEmpty = false }: { fromEmpty?: boolean }) {
  const result = fromEmpty ? "/search/results?from=categories-empty" : "/search/results?from=categories";
  const restaurant = fromEmpty ? "/restaurant?from=categories-empty" : "/restaurant?from=categories";
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <div className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <div className={styles.titleRow}>
          <Link href={fromEmpty ? "/search/no-results" : "/"} className={styles.back} aria-label="رجوع"><CategoriesGlyph name="back" /></Link>
          <h1>كل الأصناف</h1>
        </div>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.content}>
          <CategorySources resultsHref={result} />
          <ul className={styles.chips} aria-label="الفلترة" tabIndex={0}>{chips.map(([title, glyph], index) => <li key={title}><button type="button" disabled aria-pressed={index === 0}><CategoriesGlyph name={glyph} />{title}</button></li>)}</ul>
          <CategoryBanner restaurantHref={restaurant} />
          <CategoryCards resultsHref={result} />
        </div>
      </main>
    </div>
  );
}

function CategoriesWithOrigin() {
  return <CategoriesLayout fromEmpty={useSearchParams().get("from") === "no-results"} />;
}

export function CategoriesScreen() {
  return <Suspense fallback={<CategoriesLayout />}><CategoriesWithOrigin /></Suspense>;
}

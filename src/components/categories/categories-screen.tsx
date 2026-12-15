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

const englishChips = [["All", "all"], ["Most ordered", "popular"], ["New", "new"], ["Filter", "filter"]] as const;
type Locale = "ar" | "en";
type Theme = "light" | "dark";

function CategoriesLayout({ fromEmpty = false, fromFavorites = false, locale, theme }: { fromEmpty?: boolean; fromFavorites?: boolean; locale: Locale; theme: Theme }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const prefix = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const result = `${prefix}/search/results?from=${fromEmpty ? "categories-empty" : "categories"}`;
  const restaurant = `${prefix}/restaurant?from=${fromEmpty ? "categories-empty" : "categories"}`;
  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <div className={styles.titleRow}>
          <Link href={fromFavorites && dark && !en ? "/ar/dark/account/favorites/empty" : fromEmpty ? `${prefix}/search/no-results` : (prefix || "/")} className={styles.back} aria-label={en ? "Back" : "رجوع"}><CategoriesGlyph name="back" /></Link>
          <h1>{en ? "All categories" : "كل الأصناف"}</h1>
        </div>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.content}>
          <CategorySources locale={locale} resultsHref={dark ? undefined : result} />
          <ul className={styles.chips} aria-label={en ? "Filters" : "الفلترة"} tabIndex={0}>{(en ? englishChips : chips).map(([title, glyph], index) => <li key={title}><button type="button" disabled aria-pressed={index === 0}><CategoriesGlyph name={glyph} />{title}</button></li>)}</ul>
          <CategoryBanner locale={locale} restaurantHref={dark ? undefined : restaurant} />
          <CategoryCards locale={locale} onlyPizza={dark} resultsHref={dark && !en ? undefined : result} />
        </div>
      </main>
    </div>
  );
}

function CategoriesWithOrigin({ locale, theme }: { locale: Locale; theme: Theme }) {
  const from = useSearchParams().get("from");
  return <CategoriesLayout theme={theme} locale={locale} fromEmpty={from === "no-results"} fromFavorites={from === "favorites-empty"} />;
}

export function CategoriesScreen({ locale = "ar", theme = "light" }: { locale?: Locale; theme?: Theme }) {
  return <Suspense fallback={<CategoriesLayout theme={theme} locale={locale} />}><CategoriesWithOrigin theme={theme} locale={locale} /></Suspense>;
}

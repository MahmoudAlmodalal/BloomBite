"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { HomeGlyph } from "../home/home-glyph";
import cart from "../checkout/cart.module.css";
import { CategoryBanner, CategoryCards, CategorySources } from "./category-cards";
import { CategoriesGlyph } from "./categories-glyph";
import { demoSearchHref } from "@/lib/demo-search";
import styles from "./categories.module.css";

type Locale = "ar" | "en";
type Theme = "light" | "dark";

function CategoriesLayout({ fromEmpty = false, fromFavorites = false, locale, theme }: { fromEmpty?: boolean; fromFavorites?: boolean; locale: Locale; theme: Theme }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const prefix = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const result = `${prefix}/search/results?from=${fromEmpty ? "categories-empty" : "categories"}`;
  const searchHref = (term: string) => demoSearchHref(prefix, term, fromEmpty ? "categories-empty" : "categories");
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
          <CategorySources locale={locale} searchHref={searchHref} />
          <CategoryBanner locale={locale} burgerHref={searchHref(en ? "Burger" : "برجر")} />
          <h2 className={styles.catalogTitle}>{en ? "Browse the demo catalog" : "تصفّح القائمة التجريبية"}</h2>
          <CategoryCards locale={locale} pizzaHref={result} searchHref={searchHref} />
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

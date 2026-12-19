"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { HomeGlyph } from "../home/home-glyph";
import cart from "../checkout/cart.module.css";
import { CategoriesGlyph } from "./categories-glyph";
import { LiveCategories } from "./live-categories";
import styles from "./categories.module.css";
import liveStyles from "./live-categories.module.css";

type Locale = "ar" | "en";
type Theme = "light" | "dark";

function CategoriesLayout({
  fromEmpty = false,
  fromFavorites = false,
  selectedSlug,
  loading = false,
  locale,
  theme,
}: {
  fromEmpty?: boolean;
  fromFavorites?: boolean;
  selectedSlug?: string;
  loading?: boolean;
  locale: Locale;
  theme: Theme;
}) {
  const en = locale === "en";
  const dark = theme === "dark";
  const prefix = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <div className={styles.titleRow}>
          <Link
            href={fromFavorites && dark ? `${prefix}/account/favorites/empty` : fromEmpty ? `${prefix}/search/no-results` : (prefix || "/")}
            className={styles.back}
            aria-label={en ? "Back" : "رجوع"}
          >
            <CategoriesGlyph name="back" />
          </Link>
          <h1>{en ? "All categories" : "كل الأصناف"}</h1>
        </div>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.content}>
          {loading ? (
            <section className={liveStyles.section} aria-live="polite">
              <div className={liveStyles.message}>{en ? "Loading categories..." : "جاري تحميل الأصناف..."}</div>
            </section>
          ) : (
            <LiveCategories locale={locale} root={prefix} selectedSlug={selectedSlug} />
          )}
        </div>
      </main>
    </div>
  );
}

function CategoriesWithOrigin({ locale, theme }: { locale: Locale; theme: Theme }) {
  const params = useSearchParams();
  const from = params.get("from");
  const selectedSlug = params.get("category") ?? undefined;
  return (
    <CategoriesLayout
      theme={theme}
      locale={locale}
      fromEmpty={from === "no-results"}
      fromFavorites={from === "favorites-empty"}
      selectedSlug={selectedSlug}
    />
  );
}

export function CategoriesScreen({ locale = "ar", theme = "light" }: { locale?: Locale; theme?: Theme }) {
  return (
    <Suspense fallback={<CategoriesLayout theme={theme} locale={locale} loading />}>
      <CategoriesWithOrigin theme={theme} locale={locale} />
    </Suspense>
  );
}

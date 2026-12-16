"use client";

import Image from "next/image";
import Link from "next/link";
import { cleanSearchTerm, demoSearchHref, readDemoSearchOrigin } from "@/lib/demo-search";
import { pizzaFilterParams, readPizzaFilters } from "@/lib/demo-pizza-filters";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { ProductGlyph } from "./product-glyph";
import styles from "./product.module.css";

function ProductBack({ fallbackHref, locale, dark }: { fallbackHref: string; dark: boolean; locale: "ar" | "en" }) {
  const params = useSearchParams();
  const from = params.get("from");
  const prefix = locale === "en" ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const categoryFrom = from === "category-search" ? "search" : from === "category-categories-empty" ? "categories-empty" : from === "category-categories" ? "categories" : null;
  const pizzaParams = pizzaFilterParams(readPizzaFilters(params), cleanSearchTerm(params.get("q")));
  if (categoryFrom) pizzaParams.set("from", categoryFrom);
  const href = from === "search-query" ? demoSearchHref(prefix, params.get("q") ?? "", readDemoSearchOrigin(params.get("origin"))) :
    locale === "ar" && dark && from === "favorites" ? "/ar/dark/account/favorites" :
    categoryFrom || from === "category" ? `${prefix}/search/results${pizzaParams.size ? `?${pizzaParams}` : ""}` :
    from === "home" && prefix ? prefix : fallbackHref;
  return <ProductBackLink href={href} locale={locale} dark={dark} />;
}

function ProductBackLink({ href, locale, dark }: { href: string; dark: boolean; locale: "ar" | "en" }) {
  return <Link className={`${styles.action} ${styles.back}`} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}><ProductGlyph dark={dark} locale={locale} name="back" /></Link>;
}

export function ProductHero({ backHref, locale = "ar", dark = false }: { backHref: string; dark?: boolean; locale?: "ar" | "en" }) {
  return (
    <header className={styles.hero}>
      <Image src="/bloombite/search/napoli.jpg" fill preload sizes="(min-width: 1440px) 630px, (min-width: 768px) 45vw, 390px" alt="" />
      <span className={styles.scrim} aria-hidden="true" />
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <Suspense fallback={<ProductBackLink href={backHref} locale={locale} dark={dark} />}><ProductBack fallbackHref={backHref} locale={locale} dark={dark} /></Suspense>
      <button className={`${styles.action} ${styles.favorite}`} type="button" aria-label={locale === "en" ? "Favorite" : "المفضلة"} disabled><ProductGlyph dark={dark} locale={locale} name="heart" /></button>
      <button className={`${styles.action} ${styles.share}`} type="button" aria-label={locale === "en" ? "Share" : "مشاركة"} disabled><ProductGlyph dark={dark} locale={locale} name="share" /></button>
      <div className={styles.pager} aria-hidden="true"><span /><span /><span /></div>
    </header>
  );
}

export function ProductOverview({ locale = "ar", dark = false }: { dark?: boolean; locale?: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <>
      <div className={styles.title}>
        <h1>{en ? "Margherita Pizza" : "بيتزا مارغريتا"}</h1>
        <span><ProductGlyph dark={dark} locale={locale} name="popular" />{en ? "Most ordered" : "الأكثر طلبًا"}</span>
      </div>
      <p className={styles.description}>{en ? "Natural tomato sauce, fresh mozzarella and basil leaves." : "صلصة طماطم طبيعية، جبنة موزاريلا طازجة، وأوراق الريحان."}</p>
      <div className={styles.meta}>
        <div className={styles.metaInfo}>
          <span className={styles.delivery}><ProductGlyph dark={dark} locale={locale} name="time" /><span>{en ? "25 - 35 min" : "25 - 35 دقيقة"}</span></span>
          <span className={styles.separator} aria-hidden="true">|</span>
          <span className={styles.rating}><ProductGlyph dark={dark} locale={locale} name="star" /><strong>4.8</strong><bdi>(1,590)</bdi></span>
        </div>
        <span className={styles.price} dir="ltr">{en ? <>22.00<small>₪</small></> : <><small>₪</small>22.00</>}</span>
      </div>
      <Link className={styles.restaurant} href={en ? (dark ? "/en/dark/restaurant" : "/en/restaurant") : dark ? "/ar/dark/restaurant" : "/restaurant"}>
        <span className={styles.logo}><ProductGlyph dark={dark} locale={locale} name="chef" />Italiano</span>
        <span className={styles.restaurantCopy}>
          <strong>{en ? "Italiano Restaurant" : "مطعم إيطاليانو"}<span><ProductGlyph dark={dark} locale={locale} name="verified" /></span></strong>
          <small>{en ? "Authentic Italian dishes" : "أطباق إيطالية أصلية"}</small>
        </span>
        <ProductGlyph dark={dark} locale={locale} name="restaurantArrow" />
      </Link>
    </>
  );
}

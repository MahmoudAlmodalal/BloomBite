"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { ProductGlyph } from "./product-glyph";
import styles from "./product.module.css";

function ProductBack({ fallbackHref, locale }: { fallbackHref: string; locale: "ar" | "en" }) {
  const from = useSearchParams().get("from");
  const prefix = locale === "en" ? "/en" : "";
  const href = from === "category-search" ? `${prefix}/search/results?from=search` :
    from === "category-categories" && prefix ? `${prefix}/search/results?from=categories` :
    from === "category-categories-empty" && prefix ? `${prefix}/search/results?from=categories-empty` :
    from === "category" ? `${prefix}/search/results` : from === "home" && prefix ? prefix : fallbackHref;
  return <ProductBackLink href={href} locale={locale} />;
}

function ProductBackLink({ href, locale }: { href: string; locale: "ar" | "en" }) {
  return <Link className={`${styles.action} ${styles.back}`} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}><ProductGlyph name="back" /></Link>;
}

export function ProductHero({ backHref, locale = "ar" }: { backHref: string; locale?: "ar" | "en" }) {
  return (
    <header className={styles.hero}>
      <Image src="/bloombite/search/napoli.jpg" fill preload sizes="390px" alt="" />
      <span className={styles.scrim} aria-hidden="true" />
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <Suspense fallback={<ProductBackLink href={backHref} locale={locale} />}><ProductBack fallbackHref={backHref} locale={locale} /></Suspense>
      <button className={`${styles.action} ${styles.favorite}`} type="button" aria-label={locale === "en" ? "Favorite" : "المفضلة"} disabled><ProductGlyph name="heart" /></button>
      <button className={`${styles.action} ${styles.share}`} type="button" aria-label={locale === "en" ? "Share" : "مشاركة"} disabled><ProductGlyph name="share" /></button>
      <div className={styles.pager} aria-hidden="true"><span /><span /><span /></div>
    </header>
  );
}

export function ProductOverview({ locale = "ar" }: { locale?: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <>
      <div className={styles.title}>
        <h1>{en ? "Margherita Pizza" : "بيتزا مارغريتا"}</h1>
        <span><ProductGlyph name="popular" />{en ? "Most ordered" : "الأكثر طلبًا"}</span>
      </div>
      <p className={styles.description}>{en ? "Natural tomato sauce, fresh mozzarella and basil leaves." : "صلصة طماطم طبيعية، جبنة موزاريلا طازجة، وأوراق الريحان."}</p>
      <div className={styles.meta}>
        <div className={styles.metaInfo}>
          <span className={styles.delivery}><ProductGlyph name="time" /><span>{en ? "25 - 35 min" : "25 - 35 دقيقة"}</span></span>
          <span className={styles.separator} aria-hidden="true">|</span>
          <span className={styles.rating}><ProductGlyph name="star" /><strong>4.8</strong><bdi>(1,590)</bdi></span>
        </div>
        <span className={styles.price} dir="ltr">{en ? <>22.00<small>₪</small></> : <><small>₪</small>22.00</>}</span>
      </div>
      <Link className={styles.restaurant} href={en ? "/en/restaurant" : "/restaurant"}>
        <span className={styles.logo}><ProductGlyph name="chef" />Italiano</span>
        <span className={styles.restaurantCopy}>
          <strong>{en ? "Italiano Restaurant" : "مطعم إيطاليانو"}<span><ProductGlyph name="verified" /></span></strong>
          <small>{en ? "Authentic Italian dishes" : "أطباق إيطالية أصلية"}</small>
        </span>
        <ProductGlyph name="restaurantArrow" />
      </Link>
    </>
  );
}

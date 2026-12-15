"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { ProductGlyph } from "./product-glyph";
import styles from "./product.module.css";

function ProductBack({ fallbackHref }: { fallbackHref: string }) {
  const from = useSearchParams().get("from");
  const href = from === "category-search" ? "/search/results?from=search" : from === "category" ? "/search/results" : fallbackHref;
  return <ProductBackLink href={href} />;
}

function ProductBackLink({ href }: { href: string }) {
  return <Link className={`${styles.action} ${styles.back}`} href={href} aria-label="رجوع"><ProductGlyph name="back" /></Link>;
}

export function ProductHero({ backHref }: { backHref: string }) {
  return (
    <header className={styles.hero}>
      <Image src="/bloombite/search/napoli.jpg" fill preload sizes="390px" alt="" />
      <span className={styles.scrim} aria-hidden="true" />
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <Suspense fallback={<ProductBackLink href={backHref} />}><ProductBack fallbackHref={backHref} /></Suspense>
      <button className={`${styles.action} ${styles.favorite}`} type="button" aria-label="المفضلة" disabled><ProductGlyph name="heart" /></button>
      <button className={`${styles.action} ${styles.share}`} type="button" aria-label="مشاركة" disabled><ProductGlyph name="share" /></button>
      <div className={styles.pager} aria-hidden="true"><span /><span /><span /></div>
    </header>
  );
}

export function ProductOverview() {
  return (
    <>
      <div className={styles.title}>
        <h1>بيتزا مارغريتا</h1>
        <span><ProductGlyph name="popular" />الأكثر طلبًا</span>
      </div>
      <p className={styles.description}>صلصة طماطم طبيعية، جبنة موزاريلا طازجة، وأوراق الريحان.</p>
      <div className={styles.meta}>
        <div className={styles.metaInfo}>
          <span className={styles.delivery}><ProductGlyph name="time" /><span>25 - 35 دقيقة</span></span>
          <span className={styles.separator} aria-hidden="true">|</span>
          <span className={styles.rating}><ProductGlyph name="star" /><strong>4.8</strong><bdi>(1,590)</bdi></span>
        </div>
        <span className={styles.price} dir="ltr"><small>₪</small>22.00</span>
      </div>
      <Link className={styles.restaurant} href="/restaurant">
        <span className={styles.logo}><ProductGlyph name="chef" />Italiano</span>
        <span className={styles.restaurantCopy}>
          <strong>مطعم إيطاليانو<span><ProductGlyph name="verified" /></span></strong>
          <small>أطباق إيطالية أصلية</small>
        </span>
        <ProductGlyph name="restaurantArrow" />
      </Link>
    </>
  );
}

import { Suspense } from "react";
import { RestaurantBack } from "./restaurant-back";
import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantCover() {
  return <div className={styles.hero} aria-hidden="true"><Image src="/bloombite/home/restaurant-ramen.png" alt="" fill preload sizes="(min-width: 768px) 100vw, 390px" /><span className={styles.scrim} /></div>;
}

export function RestaurantChrome({ backHref, dark = false, locale = "ar" }: { backHref: string; dark?: boolean; locale?: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <header className={styles.chrome}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.actions}>
        <Suspense fallback={<Link className={styles.action} href={backHref} aria-label={en ? "Back" : "رجوع"}><RestaurantGlyph dark={dark} locale={locale} name="back" /></Link>}><RestaurantBack fallback={backHref} locale={locale} dark={dark} /></Suspense>
      </div>
    </header>
  );
}

export function RestaurantOverview({ dark = false, reviewsHref, searchHref, locale = "ar" }: { dark?: boolean; reviewsHref?: string; searchHref: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const rating = <><strong><RestaurantGlyph dark={dark} locale={locale} name="star" /><bdi>4.7</bdi></strong><span className={styles.reviews}>{reviewsHref ? (en ? "Sample reviews" : "تقييمات تجريبية") : (en ? "Sample rating" : "تقييم تجريبي")}{reviewsHref && <RestaurantGlyph dark={dark} locale={locale} name="reviewArrow" />}</span></>;
  return (
    <>
      <div className={styles.heading}>
        <div><h1>{en ? "Samboro Ramen" : "سامبورو رامن"}</h1><span className={styles.openStatus}>{en ? "Demo restaurant" : "مطعم تجريبي"}</span></div>
        <p>{en ? "Japanese · Ramen · Noodles" : "ياباني · رامن · نودلز"}</p>
      </div>
      <div className={styles.stats}>
        {reviewsHref ? <Link href={reviewsHref} className={styles.stat}>{rating}</Link> : <div className={styles.stat}>{rating}</div>}
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}><strong><RestaurantGlyph dark={dark} locale={locale} name="clock" /><bdi>20–30</bdi> {en ? "min" : "دقيقة"}</strong><span>{en ? "Sample estimate" : "وقت توصيل تجريبي"}</span></div>
      </div>
      <Link className={styles.offer} href={searchHref}>
        <span className={styles.offerIcon}><RestaurantGlyph dark={dark} locale={locale} name="search" /></span>
        <span><strong>{en ? "Looking for something to order?" : "بدك تختار وجبة للسلة؟"}</strong><small>{en ? "Find dishes you can add in this demo" : "دوّر على وجبات بتقدر تضيفها بهالمعاينة"}</small></span>
        <RestaurantGlyph dark={dark} locale={locale} name="offerArrow" />
      </Link>
    </>
  );
}

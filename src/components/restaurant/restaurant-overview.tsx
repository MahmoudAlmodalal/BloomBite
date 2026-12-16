import { Suspense } from "react";
import { RestaurantBack } from "./restaurant-back";
import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { RestaurantGlyph, type RestaurantGlyphName } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantCover() {
  return <div className={styles.hero} aria-hidden="true"><Image src="/bloombite/home/restaurant-ramen.png" alt="" fill preload sizes="(min-width: 768px) 100vw, 390px" /><span className={styles.scrim} /></div>;
}

export function RestaurantChrome({ backHref, dark = false, locale = "ar" }: { backHref: string; dark?: boolean; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const actions: ReadonlyArray<[RestaurantGlyphName, string]> = en ? [["favorite", "Favorite"], ["share", "Share"], ["search", "Search menu"]] : [["favorite", "المفضلة"], ["share", "مشاركة"], ["search", "بحث في القائمة"]];
  return (
    <header className={styles.chrome}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.actions}>
        <Suspense fallback={<Link className={styles.action} href={backHref} aria-label={en ? "Back" : "رجوع"}><RestaurantGlyph dark={dark} locale={locale} name="back" /></Link>}><RestaurantBack fallback={backHref} locale={locale} dark={dark} /></Suspense>
        <div className={styles.actionGroup} dir="ltr">
          {actions.map(([icon, label]) => <button key={icon} className={styles.action} type="button" aria-label={label} disabled><RestaurantGlyph dark={dark} locale={locale} name={icon} /></button>)}
        </div>
      </div>
    </header>
  );
}

export function RestaurantOverview({ dark = false, reviewsHref, locale = "ar" }: { dark?: boolean; reviewsHref?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const rating = <><strong><RestaurantGlyph dark={dark} locale={locale} name="star" /><bdi>4,7</bdi></strong><span className={styles.reviews}>{en ? "3.2K reviews" : "٣٫٢ ألف تقييم"}<RestaurantGlyph dark={dark} locale={locale} name="reviewArrow" /></span></>;
  return (
    <>
      <div className={styles.heading}>
        <div><h1>{en ? "Samboro Ramen" : "سامبورو رامن"}</h1><span className={styles.openStatus}>{en ? "Open now" : "مفتوح الآن"}</span></div>
        <p>{en ? "Japanese • Ramen • Noodles  ·  1.2 km" : "ياباني • رامن • نودلز . 1,2 كم"}</p>
      </div>
      <div className={styles.stats}>
        {reviewsHref ? <Link href={reviewsHref} className={styles.stat}>{rating}</Link> : <div className={styles.stat}>{rating}</div>}
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}><strong><RestaurantGlyph dark={dark} locale={locale} name="clock" /><bdi>30-20</bdi></strong><span>{en ? "min" : "دقيقة"}</span></div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}><strong><RestaurantGlyph dark={dark} locale={locale} name="delivery" />{en ? "Free" : "مجاني"}</strong><span>{en ? "Delivery" : "التوصيل"}</span></div>
      </div>
      <div className={styles.offer}>
        <span className={styles.offerIcon}><RestaurantGlyph dark={dark} locale={locale} name="percent" /></span>
        <div><strong>{en ? "40% off your order" : "خصم 40٪ على طلبك"}</strong><p>{en ? "Up to ₪30 • Use code " : "حتى 30 ₪ • استخدم كود "}<bdi>BLOOM40</bdi></p></div>
        <RestaurantGlyph dark={dark} locale={locale} name="offerArrow" />
      </div>
    </>
  );
}

export function RestaurantCartBar({ cartHref, dark = false, locale = "ar" }: { cartHref?: string; dark?: boolean; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const content = <>
    <span className={styles.cartIcon}><RestaurantGlyph dark={dark} locale={locale} name="bag" /></span>
    <span className={styles.cartCopy}><strong>{en ? "View cart" : "عرض السلة"}</strong><span>{en ? "3 items • Free delivery" : "3 أصناف • توصيل مجاني"}</span></span>
    <strong className={styles.cartAmount} dir="ltr">{en ? "₪114" : "114 ₪"}</strong>
  </>;
  return (
    <div className={styles.cartDock}>
      {cartHref ? <Link href={cartHref} className={styles.cartBar}>{content}</Link> : <button className={styles.cartBar} type="button" disabled>{content}</button>}
      <span className={styles.indicator} aria-hidden="true" />
    </div>
  );
}

import { Suspense } from "react";
import { RestaurantBack } from "./restaurant-back";
import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { RestaurantGlyph, type RestaurantGlyphName } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantCover() {
  return <div className={styles.hero} aria-hidden="true"><Image src="/bloombite/home/restaurant-ramen.png" alt="" fill preload sizes="390px" /><span className={styles.scrim} /></div>;
}

export function RestaurantChrome({ backHref }: { backHref: string }) {
  const actions: ReadonlyArray<[RestaurantGlyphName, string]> = [["favorite", "المفضلة"], ["share", "مشاركة"], ["search", "بحث في القائمة"]];
  return (
    <header className={styles.chrome}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.actions}>
        <Suspense fallback={<Link className={styles.action} href={backHref} aria-label="رجوع"><RestaurantGlyph name="back" /></Link>}><RestaurantBack fallback={backHref} /></Suspense>
        <div className={styles.actionGroup} dir="ltr">
          {actions.map(([icon, label]) => <button key={icon} className={styles.action} type="button" aria-label={label} disabled><RestaurantGlyph name={icon} /></button>)}
        </div>
      </div>
    </header>
  );
}

export function RestaurantOverview() {
  return (
    <>
      <div className={styles.heading}>
        <div><h1>سامبورو رامن</h1><span className={styles.openStatus}>مفتوح الآن</span></div>
        <p>ياباني • رامن • نودلز . 1,2 كم</p>
      </div>
      <div className={styles.stats}>
        <div className={styles.stat}><strong><RestaurantGlyph name="star" /><bdi>4,7</bdi></strong><span className={styles.reviews}>٣٫٢ ألف تقييم<RestaurantGlyph name="reviewArrow" /></span></div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}><strong><RestaurantGlyph name="clock" /><bdi>30-20</bdi></strong><span>دقيقة</span></div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}><strong><RestaurantGlyph name="delivery" />مجاني</strong><span>التوصيل</span></div>
      </div>
      <div className={styles.offer}>
        <span className={styles.offerIcon}><RestaurantGlyph name="percent" /></span>
        <div><strong>خصم 40٪ على طلبك</strong><p>حتى 30 ₪ • استخدم كود <bdi>BLOOM40</bdi></p></div>
        <RestaurantGlyph name="offerArrow" />
      </div>
    </>
  );
}

export function RestaurantCartBar({ cartHref }: { cartHref?: string }) {
  const content = <>
    <span className={styles.cartIcon}><RestaurantGlyph name="bag" /></span>
    <span className={styles.cartCopy}><strong>عرض السلة</strong><span>3 أصناف • توصيل مجاني</span></span>
    <strong className={styles.cartAmount} dir="ltr">114 ₪</strong>
  </>;
  return (
    <div className={styles.cartDock}>
      {cartHref ? <Link href={cartHref} className={styles.cartBar}>{content}</Link> : <button className={styles.cartBar} type="button" disabled>{content}</button>}
      <span className={styles.indicator} aria-hidden="true" />
    </div>
  );
}

import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

type HomeDealsProps = {
  remaining: readonly [hours: string, minutes: string, seconds: string];
  orderHref?: string;
  onOrder?: () => void;
};

export function HomeDeals({ remaining, orderHref, onOrder }: HomeDealsProps) {
  const [hours, minutes, seconds] = remaining;
  return (
    <section className={styles.deals} lang="ar" dir="rtl" aria-label="عروض اليوم">
      <div className={styles.dealTitle}><HomeGlyph name="tag" /><div><h2>عروض اليوم</h2><p>عروض خاصة لفترة محدودة</p></div></div>
      <span className={styles.dealRule} aria-hidden="true" />
      <div className={styles.countdown} dir="ltr">
        <span lang="ar" dir="rtl">ينتهي خلال</span>
        <time className={styles.timer} aria-label={`${hours}:${minutes}:${seconds}`}>
          <b>{hours}</b><span>:</span><b>{minutes}</b><span>:</span><b>{seconds}</b><HomeGlyph name="clock" />
        </time>
      </div>
      <article className={styles.offer}>
        <div className={styles.offerPhoto} aria-hidden="true"><Image src="/bloombite/home/offer-pizza.jpg" alt="" fill unoptimized sizes="336px" /></div>
        <div className={styles.offerShade} aria-hidden="true" />
        <strong className={styles.ribbon}>خصم 30%</strong>
        <p className={styles.offerCaption}>على جميع أنواع البيتزا</p>
        {orderHref ? <Link className={styles.offerButton} href={orderHref}>اطلب الآن<HomeGlyph name="cta" /></Link> :
          <button className={styles.offerButton} type="button" onClick={onOrder} disabled={!onOrder}>اطلب الآن<HomeGlyph name="cta" /></button>}
      </article>
      <span className={styles.pager} aria-hidden="true" />
    </section>
  );
}

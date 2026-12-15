import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

type HomeDealsProps = {
  titleHref?: string;
  locale?: "ar" | "en";
  remaining: readonly [hours: string, minutes: string, seconds: string];
  orderHref?: string;
  onOrder?: () => void;
};

export function HomeDeals({ remaining, orderHref, onOrder, titleHref, locale = "ar" }: HomeDealsProps) {
  const en = locale === "en";
  const title = en ? "Today's Deals" : "عروض اليوم";
  const order = en ? "Order now" : "اطلب الآن";
  const [hours, minutes, seconds] = remaining;
  const heading = <><HomeGlyph name="tag" /><div><h2>{title}</h2><p>{en ? "Limited-time special offers" : "عروض خاصة لفترة محدودة"}</p></div></>;
  return (
    <section className={styles.deals} lang={locale} dir={en ? "ltr" : "rtl"} aria-label={title}>
      {titleHref ? <Link className={styles.dealTitle} href={titleHref}>{heading}</Link> : <div className={styles.dealTitle}>{heading}</div>}
      <span className={styles.dealRule} aria-hidden="true" />
      <div className={styles.countdown} dir="ltr">
        <span dir={en ? "ltr" : "rtl"}>{en ? "Ends in" : "ينتهي خلال"}</span>
        <time className={styles.timer} aria-label={`${hours}:${minutes}:${seconds}`}>
          <b>{hours}</b><span>:</span><b>{minutes}</b><span>:</span><b>{seconds}</b><HomeGlyph name="clock" />
        </time>
      </div>
      <article className={styles.offer}>
        <div className={styles.offerPhoto} aria-hidden="true"><Image src="/bloombite/home/offer-pizza.jpg" alt="" fill unoptimized sizes="336px" /></div>
        <div className={styles.offerShade} aria-hidden="true" />
        <strong className={styles.ribbon}>{en ? "30% OFF" : "خصم 30%"}</strong>
        <p className={styles.offerCaption}>{en ? "On all pizzas" : "على جميع أنواع البيتزا"}</p>
        {orderHref ? <Link className={styles.offerButton} href={orderHref}>{order}<HomeGlyph name="cta" /></Link> :
          <button className={styles.offerButton} type="button" onClick={onOrder} disabled={!onOrder}>{order}<HomeGlyph name="cta" /></button>}
      </article>
      <span className={styles.pager} aria-hidden="true" />
    </section>
  );
}

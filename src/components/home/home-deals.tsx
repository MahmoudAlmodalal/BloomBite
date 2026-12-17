import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

export function HomeDeals({ root = "", locale = "ar" }: { root?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const title = en ? "Featured in the demo" : "مميّز في القائمة التجريبية";
  return (
    <section className={styles.deals} lang={locale} dir={en ? "ltr" : "rtl"} aria-label={title}>
      <div className={styles.dealTitle}><HomeGlyph name="tag" /><div><h2>{title}</h2><p>{en ? "Explore what's in the catalog" : "تصفّح الأصناف الموجودة"}</p></div></div>
      <article className={styles.offer}>
        <div className={styles.offerPhoto} aria-hidden="true"><Image src="/bloombite/home/offer-pizza.jpg" alt="" fill unoptimized sizes="(min-width: 1000px) 55vw, 390px" /></div>
        <div className={styles.offerShade} aria-hidden="true" />
        <strong className={styles.ribbon}>{en ? "Pizza" : "البيتزا"}</strong>
        <Link className={styles.offerButton} href={`${root}/search/results`}>{en ? "Browse pizza" : "تصفّح البيتزا"}<HomeGlyph name="cta" /></Link>
      </article>
    </section>
  );
}

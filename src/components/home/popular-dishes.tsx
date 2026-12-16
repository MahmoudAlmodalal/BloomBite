"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { addDemoQuickPick } from "@/lib/demo-cart";
import { quickPicks, type QuickPickId } from "@/lib/demo-quick-picks";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const dishes = [
  { id: "burger", rank: 1, rating: "4.8 (12,340)" },
  { id: "pasta", rank: 2, rating: "4.7 (8,921)" },
] as const;

export function PopularDishes({ locale = "ar", theme = "light", seeAllHref, cartHref }: { locale?: "ar" | "en"; theme?: "light" | "dark"; seeAllHref?: string; cartHref: string }) {
  const en = locale === "en";
  const title = en ? "Most ordered" : "الأكثر طلبًا";
  const add = en ? "Add to cart" : "أضف إلى السلة";
  const order = en ? [...dishes].reverse() : dishes;
  const [lastAdded, setLastAdded] = useState<{ id: QuickPickId; count: number }>();
  const nameAdded = lastAdded && quickPicks[lastAdded.id].name[locale];
  const addedText = lastAdded && (en ? `${nameAdded} added · Cart (${lastAdded.count})` : `تمت إضافة ${nameAdded} · السلة (${lastAdded.count})`);
  return (
    <section className={styles.popular} aria-label={title} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={`${styles.sectionHeader} ${styles.popularHeader}`}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="flame" />{title}</h2>
          <p>{en ? "Meals our customers love" : "الوجبات التي يفضلها عملاؤنا"}</p>
        </div>
        {seeAllHref && <Link className={styles.seeAll} href={seeAllHref}>{en ? "See all" : "عرض الكل"}<HomeGlyph name="back" /></Link>}
      </div>
      <ul className={styles.dishList} dir="ltr">
        {order.map(({ id, rank, rating }) => {
          const pick = quickPicks[id];
          const name = pick.name[locale];
          return (
            <li key={id}>
              <article className={styles.dish}>
                <div className={styles.dishPhoto}>
                  <div className={styles.dishImage} data-dish={id}>
                    <Image src={pick.photo} alt="" fill unoptimized sizes="(min-width: 1000px) 25vw, (min-width: 768px) 46vw, 170px" />
                  </div>
                  <span className={styles.rank}>#{rank}<HomeGlyph name="crown" /></span>
                </div>
                <div className={styles.dishInfo}>
                  <h3 dir={en ? "ltr" : "rtl"}>{name}</h3>
                  <div className={styles.rating}>{rating}<HomeGlyph name="star" /></div>
                  <div className={styles.buyRow} dir={en ? "ltr" : "rtl"}>
                    <bdi className={styles.price} dir="ltr">{pick.unitPrice}<small>₪</small></bdi>
                    <button className={styles.add} type="button" onClick={() => setLastAdded({ id, count: addDemoQuickPick(id, locale, theme) })} aria-label={`${add}: ${name}`}><HomeGlyph name="addCart" />{add}</button>
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
      <div className={styles.quickFeedback} data-added={Boolean(lastAdded)}>
        <p role="status">{addedText}</p>
        {lastAdded && <Link href={cartHref}>{en ? "View cart" : "عرض السلة"}<HomeGlyph name="back" /></Link>}
      </div>
    </section>
  );
}

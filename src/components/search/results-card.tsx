import Image from "next/image";
import Link from "next/link";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

import type { resultCards, resultCardsEnglish } from "@/lib/demo-pizza-results";

export function ResultsCard({ card, locale = "ar", href }: { card: (typeof resultCards)[number] | (typeof resultCardsEnglish)[number]; locale?: "ar" | "en"; href?: string }) {
  const { kind, name, maker, time, rating, price, photo, description } = card;
  const en = locale === "en";
  const content = <>
      <div className={styles.cardCopy}>
        <div className={styles.maker}>
          <div className={styles.makerCopy}><strong>{maker}</strong><span><ResultsGlyph name="star" /><bdi>{rating}</bdi><span className={styles.separator}>|</span><ResultsGlyph name="clock" /><span><bdi>{time}</bdi> {en ? "min" : "دقيقة"}</span></span></div>
          <div className={styles.logo} aria-hidden="true">
            {kind === "pepperoni" ? <><ResultsGlyph name="pizza" /><span>Pizza<br />Hub</span></> : kind === "margherita" ? "Italiano" : <><ResultsGlyph name="home" />{en ? "Home Kitchen" : "أكلات بيت"}</>}
          </div>
        </div>
        <h2>{name}</h2>
        <p>{description}</p>
        <div className={styles.cardBottom}>
          <bdi>{price} ₪</bdi>{href ? <span className={styles.add} aria-hidden="true"><ResultsGlyph name="plus" /></span> : <small className={styles.previewLabel}>{en ? "Preview only" : "للمعاينة فقط"}</small>}
        </div>
      </div>
      <div className={styles.photo}>
        <Image src={photo} fill sizes="128px" alt="" />
        {kind === "vegetable" && <span className={styles.homeTag}><ResultsGlyph name="homeTag" />{en ? "Home kitchens" : "أعمال بيت"}</span>}
      </div>
  </>;
  return href ? <Link className={styles.card} data-kind={kind} href={href} aria-label={name}>{content}</Link> :
    <article className={styles.card} data-kind={kind} aria-label={name}>{content}</article>;
}

import Image from "next/image";
import Link from "next/link";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

export const resultCards = [
  { kind: "pepperoni", name: "بيتزا بيبروني", maker: "بيتزا هب", time: "20 - 30", rating: "4.8", price: "25.00", photo: "/bloombite/home/offer-pizza.jpg", description: "صلصة طماطم، جبن موتزاريلا، وشرائح البيبروني." },
  { kind: "margherita", name: "بيتزا مارغريتا", maker: "مطعم إيطاليانو", time: "25 - 35", rating: "4.7", price: "22.00", photo: "/bloombite/search/napoli.jpg", description: "صلصة طماطم طازجة، جبن موتزاريلا، وريحان." },
  { kind: "vegetable", name: "بيتزا خضار منزلية", maker: "أكلات بيت", time: "30 - 45", rating: "4.9", price: "20.00", photo: "/bloombite/results/vegetable-pizza.jpg", description: "خضار مشكلة، جبن، وصلصة خاصة." },
] as const;

export const resultCardsEnglish = [
  { ...resultCards[0], name: "Pepperoni Pizza", maker: "Pizza Hub", description: "Tomato sauce, mozzarella and pepperoni slices." },
  { ...resultCards[1], name: "Margherita Pizza", maker: "Italiano Restaurant", description: "Fresh tomato sauce, mozzarella and basil." },
  { ...resultCards[2], name: "Homemade Veggie Pizza", maker: "Home Kitchen", description: "Mixed veggies, cheese and special sauce." },
] as const;

export function ResultsCard({ card, fromSearch, locale = "ar", englishProductHref, staticCard }: { card: (typeof resultCards)[number] | (typeof resultCardsEnglish)[number]; fromSearch?: boolean; locale?: "ar" | "en"; englishProductHref?: string; staticCard?: boolean }) {
  const { kind, name, maker, time, rating, price, photo, description } = card;
  const en = locale === "en";
  const href = staticCard ? undefined : en ? englishProductHref : fromSearch ? "/product?from=category-search" : "/product?from=category";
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
          {kind === "pepperoni" && <span className={styles.hot}><ResultsGlyph name="flame" />{en ? "Most ordered" : "الأكثر طلبًا"}</span>}
          <bdi>{price} ₪</bdi><span className={styles.add} aria-hidden="true"><ResultsGlyph name="plus" /></span>
        </div>
      </div>
      <div className={styles.photo}>
        <Image src={photo} fill sizes="128px" alt="" />
        <span className={styles.cardHeart} aria-hidden="true"><ResultsGlyph name="cardHeart" /></span>
        {kind === "vegetable" && <span className={styles.homeTag}><ResultsGlyph name="homeTag" />{en ? "Home kitchens" : "أعمال بيت"}</span>}
      </div>
  </>;
  return href ? <Link className={styles.card} data-kind={kind} href={href} aria-label={name}>{content}</Link> :
    <article className={styles.card} data-kind={kind} aria-label={name}>{content}</article>;
}

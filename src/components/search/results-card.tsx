import Image from "next/image";
import Link from "next/link";
import { ResultsGlyph } from "./results-glyph";
import styles from "./results.module.css";

export const resultCards = [
  { kind: "pepperoni", name: "بيتزا بيبروني", maker: "بيتزا هب", time: "20 - 30", rating: "4.8", price: "25.00", photo: "/bloombite/home/offer-pizza.jpg", description: "صلصة طماطم، جبن موتزاريلا، وشرائح البيبروني." },
  { kind: "margherita", name: "بيتزا مارغريتا", maker: "مطعم إيطاليانو", time: "25 - 35", rating: "4.7", price: "22.00", photo: "/bloombite/search/napoli.jpg", description: "صلصة طماطم طازجة، جبن موتزاريلا، وريحان." },
  { kind: "vegetable", name: "بيتزا خضار منزلية", maker: "أكلات بيت", time: "30 - 45", rating: "4.9", price: "20.00", photo: "/bloombite/results/vegetable-pizza.jpg", description: "خضار مشكلة، جبن، وصلصة خاصة." },
] as const;

export function ResultsCard({ card, fromSearch }: { card: (typeof resultCards)[number]; fromSearch?: boolean }) {
  const { kind, name, maker, time, rating, price, photo, description } = card;
  return (
    <Link className={styles.card} data-kind={kind} href={fromSearch ? "/product?from=category-search" : "/product?from=category"} aria-label={name}>
      <div className={styles.cardCopy}>
        <div className={styles.maker}>
          <div className={styles.makerCopy}><strong>{maker}</strong><span><ResultsGlyph name="star" /><bdi>{rating}</bdi><span className={styles.separator}>|</span><ResultsGlyph name="clock" /><span><bdi>{time}</bdi> دقيقة</span></span></div>
          <div className={styles.logo} aria-hidden="true">
            {kind === "pepperoni" ? <><ResultsGlyph name="pizza" /><span>Pizza<br />Hub</span></> : kind === "margherita" ? "Italiano" : <><ResultsGlyph name="home" />أكلات بيت</>}
          </div>
        </div>
        <h2>{name}</h2>
        <p>{description}</p>
        <div className={styles.cardBottom}>
          {kind === "pepperoni" && <span className={styles.hot}><ResultsGlyph name="flame" />الأكثر طلبًا</span>}
          <bdi>{price} ₪</bdi><span className={styles.add} aria-hidden="true"><ResultsGlyph name="plus" /></span>
        </div>
      </div>
      <div className={styles.photo}>
        <Image src={photo} fill sizes="128px" alt="" />
        <span className={styles.cardHeart} aria-hidden="true"><ResultsGlyph name="cardHeart" /></span>
        {kind === "vegetable" && <span className={styles.homeTag}><ResultsGlyph name="homeTag" />أعمال بيت</span>}
      </div>
    </Link>
  );
}

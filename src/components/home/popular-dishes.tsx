import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const dishes = [
  { id: "burger", title: "برجر كلاسيك", rank: 1, price: 28, rating: "4.8 (12,340)" },
  { id: "pasta", title: "باستا بولونيز", rank: 2, price: 32, rating: "4.7 (8,921)" },
] as const;

type Dish = (typeof dishes)[number]["id"];
type PopularDishesProps = {
  favoriteIds?: readonly Dish[];
  onFavorite?: (dish: Dish) => void;
  onAdd?: (dish: Dish) => void;
  seeAllHref?: string;
  onSeeAll?: () => void;
};

export function PopularDishes({ favoriteIds = [], onFavorite, onAdd, seeAllHref, onSeeAll }: PopularDishesProps) {
  return (
    <section className={styles.popular} aria-label="الأكثر طلبًا" lang="ar" dir="rtl">
      <div className={`${styles.sectionHeader} ${styles.popularHeader}`}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="flame" />الأكثر طلبًا</h2>
          <p>الوجبات التي يفضلها عملاؤنا</p>
        </div>
        {seeAllHref ? <Link className={styles.seeAll} href={seeAllHref}>عرض الكل<HomeGlyph name="back" /></Link> :
          <button className={styles.seeAll} type="button" disabled={!onSeeAll} onClick={onSeeAll}>عرض الكل<HomeGlyph name="back" /></button>}
      </div>
      <ul className={styles.dishList} dir="ltr">
        {dishes.map((dish) => (
          <li key={dish.id}>
            <article className={styles.dish}>
              <div className={styles.dishPhoto}>
                <div className={styles.dishImage} data-dish={dish.id}>
                  <Image src={`/bloombite/home/popular-${dish.id}.jpg`} alt="" fill unoptimized sizes="170px" />
                </div>
                <button className={styles.favorite} type="button" aria-label={`المفضلة: ${dish.title}`} aria-pressed={favoriteIds.includes(dish.id)} onClick={onFavorite && (() => onFavorite(dish.id))} disabled={!onFavorite}><HomeGlyph name="heart" /></button>
                <span className={styles.rank}>#{dish.rank}<HomeGlyph name="crown" /></span>
              </div>
              <div className={styles.dishInfo}>
                <h3 dir="rtl">{dish.title}</h3>
                <div className={styles.rating}>{dish.rating}<HomeGlyph name="star" /></div>
                <div className={styles.buyRow}>
                  <span className={styles.price}>{dish.price} <small>₪</small></span>
                  <button className={styles.add} type="button" disabled={!onAdd} onClick={onAdd && (() => onAdd(dish.id))} aria-label={`أضف إلى السلة: ${dish.title}`}><HomeGlyph name="addCart" /><span dir="rtl">أضف إلى السلة</span></button>
                </div>
              </div>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}

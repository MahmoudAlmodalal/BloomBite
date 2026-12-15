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
  locale?: "ar" | "en";
  dishHref?: string;
  cartHref?: string;
  favoriteIds?: readonly Dish[];
  onFavorite?: (dish: Dish) => void;
  onAdd?: (dish: Dish) => void;
  seeAllHref?: string;
  onSeeAll?: () => void;
};

export function PopularDishes({ favoriteIds = [], onFavorite, onAdd, seeAllHref, onSeeAll, locale = "ar", dishHref, cartHref }: PopularDishesProps) {
  const en = locale === "en";
  const title = en ? "Most ordered" : "الأكثر طلبًا";
  const all = en ? "See all" : "عرض الكل";
  const add = en ? "Add to cart" : "أضف إلى السلة";
  const order = en ? [...dishes].reverse() : dishes;
  return (
    <section className={styles.popular} aria-label={title} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={`${styles.sectionHeader} ${styles.popularHeader}`}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="flame" />{title}</h2>
          <p>{en ? "Meals our customers love" : "الوجبات التي يفضلها عملاؤنا"}</p>
        </div>
        {seeAllHref ? <Link className={styles.seeAll} href={seeAllHref}>{all}<HomeGlyph name="back" /></Link> :
          <button className={styles.seeAll} type="button" disabled={!onSeeAll} onClick={onSeeAll}>{all}<HomeGlyph name="back" /></button>}
      </div>
      <ul className={styles.dishList} dir="ltr">
        {order.map((dish) => {
          const name = en ? (dish.id === "pasta" ? "Pasta Bolognese" : "Classic Burger") : dish.title;
          const addContent = <><HomeGlyph name="addCart" /><span dir={en ? "ltr" : "rtl"}>{add}</span></>;
          return (
          <li key={dish.id}>
            <article className={styles.dish}>
              <div className={styles.dishPhoto}>
                <div className={styles.dishImage} data-dish={dish.id}>
                  <Image src={`/bloombite/home/popular-${dish.id}.jpg`} alt="" fill unoptimized sizes="170px" />
                </div>
                <button className={styles.favorite} type="button" aria-label={`${en ? "Favorite" : "المفضلة"}: ${name}`} aria-pressed={favoriteIds.includes(dish.id)} onClick={onFavorite && (() => onFavorite(dish.id))} disabled={!onFavorite}><HomeGlyph name="heart" /></button>
                <span className={styles.rank}>#{dish.rank}<HomeGlyph name="crown" /></span>
              </div>
              <div className={styles.dishInfo}>
                <h3 dir={en ? "ltr" : "rtl"}>{dishHref ? <Link href={dishHref} className={styles.dishOpen}>{name}</Link> : name}</h3>
                <div className={styles.rating}>{dish.rating}<HomeGlyph name="star" /></div>
                <div className={styles.buyRow}>
                  <span className={styles.price}>{dish.price} <small>₪</small></span>
                  {cartHref ? <Link className={styles.add} href={cartHref}>{addContent}</Link> :
                    <button className={styles.add} type="button" disabled={!onAdd} onClick={onAdd && (() => onAdd(dish.id))} aria-label={`${add}: ${name}`}>{addContent}</button>}
                </div>
              </div>
            </article>
          </li>
          );
        })}
      </ul>
    </section>
  );
}

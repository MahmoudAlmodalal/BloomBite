import Link from "next/link";
import Image from "next/image";
import { DiscoveryHeading } from "./home-discovery";
import { DiscoveryGlyph, type DiscoveryGlyphName } from "./home-discovery-glyph";
import styles from "./home-restaurants.module.css";

const filters = [
  { id: "free", title: "توصيل مجاني", width: 115 },
  { id: "offers", title: "عروض", width: 82 },
  { id: "topRated", title: "الأعلى تقييمًا", width: 110 },
  { id: "speed", title: "أقل من ٢٠ د", width: 106 },
  { id: "new", title: "جديد", width: 70 },
] as const satisfies ReadonlyArray<{ id: DiscoveryGlyphName; title: string; width: number }>;

const restaurants = [
  { id: "ramen", title: "رامن هاوس", img: "restaurant-ramen.png", favorite: true, discount: "خصم ٢٠٪", discountWidth: 81, time: "٢٥-٣٥ د", timeWidth: 78, rating: "4.8", ratingCount: "(2.3k)", ratingWidth: 81, meta: "آسيوي • ياباني • $$", minimum: "أقل طلب 25 ₪", fee: null },
  { id: "wings", title: "كرسبي وينغز", img: "restaurant-wings.jpg", favorite: false, discount: null, time: "٢٠-٣٠ د", timeWidth: 71, rating: "4.6", ratingCount: "(1.1k)", ratingWidth: 78, meta: "دجاج • وجبات سريعة • $", minimum: "أقل طلب ٣٠ ₪", fee: "٧ ₪" },
  { id: "green-bowl", title: "جرين بول", img: "restaurant-green-bowl.png", favorite: false, discount: "اشترِ ١ واحصل ١", discountWidth: 114, time: "٣٠-٤٠ د", timeWidth: 71, rating: "4.7", ratingCount: "(860)", ratingWidth: 79, meta: "صحي • سلطات • $$", minimum: "أقل طلب ٣٥ ₪", fee: null },
] as const;

export type RestaurantId = (typeof restaurants)[number]["id"];
type Restaurant = {
  id: RestaurantId; title: string; img: string; favorite: boolean; discount: string | null; discountWidth?: number;
  time: string; timeWidth: number; rating: string; ratingCount: string; ratingWidth: number; meta: string; minimum: string; fee: string | null;
};
const englishRestaurants: readonly Restaurant[] = [
  { ...restaurants[0], title: "Ramen House", discount: "20% OFF", discountWidth: 85, time: "25-35 min", timeWidth: 86, meta: "Asian • Japanese • $$", minimum: "Min. order ₪25" },
  { ...restaurants[1], title: "Crispy Wings", time: "20-30 min", timeWidth: 89, meta: "Chicken • Fast food • $", minimum: "Min. order ₪30", fee: "₪7" },
  { ...restaurants[2], title: "Green Bowl", discount: "Buy 1 Get 1", discountWidth: 95, time: "30-40 min", timeWidth: 89, meta: "Healthy • Salads • $$", minimum: "Min. order ₪35" },
];
const englishFilters = [
  { id: "free", title: "Free delivery", width: 119 },
  { id: "offers", title: "Offers", width: 81 },
  { id: "topRated", title: "Top rated", width: 100 },
  { id: "speed", title: "Under 20 min", width: 119 },
  { id: "new", title: "New", width: 71 },
] as const;
type FilterId = (typeof filters)[number]["id"];

type RestaurantCardProps = {
  restaurant: Restaurant;
  locale: "ar" | "en";
  favorite: boolean;
  onFavorite?: () => void;
  onOpen?: () => void;
  restaurantHref?: string;
};

function RestaurantCard({ restaurant, favorite, onFavorite, onOpen, restaurantHref, locale }:  RestaurantCardProps) {
  const { title, img, discount, time, timeWidth, rating, ratingCount, ratingWidth, meta, minimum, fee } = restaurant;
  return (
    <article className={styles.card} data-restaurant={restaurant.id}>
      <div className={styles.photo}>
        <Image src={`/bloombite/home/${img}`} fill sizes="(min-width: 1440px) 430px, (min-width: 768px) 31vw, 350px" alt="" />
        {discount && <span className={styles.discount} style={{ width: restaurant.discountWidth }}><DiscoveryGlyph name="discount" />{discount}</span>}
        <button className={styles.favorite} type="button" aria-label={`${locale === "en" ? "Favorite" : "المفضلة"}: ${title}`} aria-pressed={favorite} disabled={!onFavorite} onClick={onFavorite}>
          <DiscoveryGlyph name={favorite ? "favorite" : "notFavorite"} />
        </button>
        <span className={styles.time} style={{ width: timeWidth }}><DiscoveryGlyph name="time" /><bdi>{time}</bdi></span>
      </div>
      <div className={styles.nameRow}>
        <h3>{restaurantHref ? <Link className={styles.open} href={restaurantHref}>{title}</Link> : onOpen ? <button className={styles.open} type="button" onClick={onOpen}>{title}</button> : title}</h3>
        <span className={styles.rating} style={{ width: ratingWidth }}><DiscoveryGlyph name="rating" /><strong>{rating}</strong><bdi>{ratingCount}</bdi></span>
      </div>
      <p className={styles.meta}>{meta}</p>
      <div className={styles.info}>
        <span className={styles.fee} data-free={fee === null}><DiscoveryGlyph name={fee === null ? "freeFee" : "paidFee"} />{fee ?? (locale === "en" ? "Free delivery" : "توصيل مجاني")}</span>
        <span>{minimum}</span>
      </div>
    </article>
  );
}

type HomeRestaurantsProps = {
  locale?: "ar" | "en";
  favoriteIds?: readonly RestaurantId[];
  restaurantHref?: string;
  onOpen?: (id: RestaurantId) => void;
  onFavorite?: (id: RestaurantId) => void;
  onFilter?: (id: FilterId) => void;
  onSeeAll?: () => void;
};

export function HomeRestaurants({ favoriteIds, restaurantHref, onOpen, onFavorite, onFilter, onSeeAll, locale = "ar" }: HomeRestaurantsProps) {
  const en = locale === "en";
  const title = en ? "All restaurants" : "كل المطاعم";
  return (
    <section className={styles.restaurants} aria-label={title}>
      <DiscoveryHeading title={title} caption={en ? "128 restaurants deliver to you" : "١٢٨ مطعم بيوصل لعندك"} locale={locale} icon={<DiscoveryGlyph name="store" />} onSeeAll={onSeeAll} />
      <ul className={styles.filters} aria-label={en ? "Filters" : "الفلترة"} tabIndex={0}>
        {(en ? englishFilters : filters).map(({ id, title, width }) => (
          <li key={id}>
            <button className={styles.chip} style={{ width }} type="button" disabled={!onFilter} onClick={onFilter && (() => onFilter(id))}>
              <DiscoveryGlyph name={id} />{title}
            </button>
          </li>
        ))}
      </ul>
      {(en ? englishRestaurants : restaurants).map((restaurant) => (
        <RestaurantCard key={restaurant.id} restaurant={restaurant} locale={locale} restaurantHref={restaurantHref}
          favorite={favoriteIds?.includes(restaurant.id) ?? restaurant.favorite}
          onFavorite={onFavorite && (() => onFavorite(restaurant.id))}
          onOpen={onOpen && (() => onOpen(restaurant.id))}
        />
      ))}
    </section>
  );
}

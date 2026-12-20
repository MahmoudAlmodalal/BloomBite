import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CatalogFailure } from "@/components/catalog/catalog-failure";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import {
  RestaurantRatingBadge,
  RestaurantRatingsProvider,
} from "@/components/reviews/restaurant-ratings";
import { getRestaurants } from "@/lib/catalog";
import { DiscoveryHeading } from "./home-discovery";
import { DiscoveryGlyph } from "./home-discovery-glyph";
import styles from "./home-restaurants.module.css";

type Props = { root: string; locale: "ar" | "en" };

export function HomeRestaurants({ root = "", locale = "ar" }: Partial<Props>) {
  const en = locale === "en";
  const title = en ? "Restaurants" : "المطاعم";
  return (
    <section className={styles.restaurants} aria-label={title}>
      <DiscoveryHeading title={title} caption={en ? "Explore menus" : "تصفّح قوائم الطعام"} icon={<DiscoveryGlyph name="store" />} />
      <Suspense fallback={<p role="status">{en ? "Loading restaurants…" : "جارٍ تحميل المطاعم…"}</p>}>
        <RestaurantList root={root} locale={locale} />
      </Suspense>
    </section>
  );
}

async function RestaurantList({ root, locale }: Props) {
  await connection();
  const result = await getRestaurants();
  if (result.status !== "ok") {
    return <CatalogFailure lang={locale} homeHref={root || "/"} missing={false} />;
  }
  if (!result.data.length) {
    return <p role="status">{locale === "en" ? "No restaurants available" : "لا توجد مطاعم متاحة"}</p>;
  }
  return (
    <RestaurantRatingsProvider>
      {result.data.map(restaurant => (
        <article key={restaurant.id} data-restaurant-id={restaurant.id} className={styles.card}>
          <CatalogImage src={restaurant.cover_url} alt="" className={styles.photo} />
          <div className={styles.copy}>
            <h3>
              <Link className={styles.open} href={`${root}/restaurants/${restaurant.slug}`} prefetch={false}>
                {restaurant.name[locale]}
              </Link>
            </h3>
            <p>{restaurant.description[locale]}</p>
            <RestaurantRatingBadge restaurantId={restaurant.id} slug={restaurant.slug} locale={locale} />
            <span className={styles.view}>{locale === "en" ? "View menu" : "عرض القائمة"}</span>
          </div>
        </article>
      ))}
    </RestaurantRatingsProvider>
  );
}

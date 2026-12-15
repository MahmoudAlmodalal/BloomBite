import type { Metadata } from "next";
import { CategoryStrip } from "@/components/home/category-strip";
import { HomeDeals } from "@/components/home/home-deals";
import { DecideForMe, HomeKitchens } from "@/components/home/home-discovery";
import { HomeHeader } from "@/components/home/home-header";
import { CartAwareHomeNav } from "@/components/home/cart-aware-home-nav";
import { HomeRestaurants } from "@/components/home/home-restaurants";
import { PopularDishes } from "@/components/home/popular-dishes";
import styles from "../home-screen.module.css";

export const metadata: Metadata = { title: "BloomBite | Home" };

export default function EnglishHome() {
  return <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
    <div className={styles.blob} aria-hidden="true" />
    <div className={styles.top}>
      <HomeHeader locale="en" address="Home – Al Rimal, Al Shuhada St." hasNotifications searchHref="/en/search" filtersHref="/en/categories" />
    </div>
    <main className={styles.scroll} aria-label="Home" tabIndex={0}>
      <div className={styles.content}>
        <HomeDeals locale="en" remaining={["02", "14", "36"]} orderHref="/en/search/results" />
        <CategoryStrip locale="en" categoryHref="/en/search/results" seeAllHref="/en/categories" />
        <PopularDishes locale="en" dishHref="/en/product?from=home" seeAllHref="/en/categories" />
        <DecideForMe locale="en" decideHref="/en/search/results" />
        <HomeKitchens locale="en" kitchenHref="/en/restaurant" />
        <HomeRestaurants locale="en" restaurantHref="/en/restaurant" />
      </div>
    </main>
    <div className={styles.bottom}><CartAwareHomeNav locale="en" homeHref="/en" cartHref="/en/cart" /></div>
  </div>;
}

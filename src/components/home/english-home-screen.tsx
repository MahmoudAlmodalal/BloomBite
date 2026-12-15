import { CategoryStrip } from "@/components/home/category-strip";
import { HomeDeals } from "@/components/home/home-deals";
import { DecideForMe, HomeKitchens } from "@/components/home/home-discovery";
import { HomeHeader } from "@/components/home/home-header";
import { CartAwareHomeNav } from "@/components/home/cart-aware-home-nav";
import { HomeRestaurants } from "@/components/home/home-restaurants";
import { PopularDishes } from "@/components/home/popular-dishes";
import styles from "@/app/home-screen.module.css";

export function EnglishHomeScreen({ theme = "light" }: { theme?: "light" | "dark" }) {
  const dark = theme === "dark";
  return <div className={styles.screen} lang="en" dir="ltr" data-theme={theme}>
    <div className={styles.blob} aria-hidden="true" />
    <div className={styles.top}>
      <HomeHeader locale="en" addressHref={dark ? "/en/dark/account/addresses?from=home" : undefined} address="Home – Al Rimal, Al Shuhada St." hasNotifications notificationsHref={dark ? "/en/dark/notifications" : undefined} searchHref={dark ? "/en/dark/search" : "/en/search"} filtersHref={dark ? "/en/dark/categories" : "/en/categories"} />
    </div>
    <main className={styles.scroll} aria-label="Home" tabIndex={0}>
      <div className={styles.content}>
        <HomeDeals locale="en" remaining={["02", "14", "36"]} orderHref={dark ? "/en/dark/search/results" : "/en/search/results"} />
        <CategoryStrip locale="en" categoryHref={dark ? "/en/dark/search/results" : "/en/search/results"} seeAllHref={dark ? "/en/dark/categories" : "/en/categories"} />
        <PopularDishes locale="en" cartHref={dark ? "/en/dark/cart" : undefined} dishHref={dark ? "/en/dark/product?from=home" : "/en/product?from=home"} seeAllHref={dark ? "/en/dark/categories" : "/en/categories"} />
        <DecideForMe locale="en" decideHref={dark ? "/en/dark/search/results" : "/en/search/results"} />
        <HomeKitchens locale="en" kitchenHref={dark ? "/en/dark/restaurant" : "/en/restaurant"} />
        <HomeRestaurants locale="en" restaurantHref={dark ? "/en/dark/restaurant" : "/en/restaurant"} />
      </div>
    </main>
    <div className={styles.bottom}>{dark ? <CartAwareHomeNav locale="en" theme="dark" ordersHref="/en/dark/orders" accountHref="/en/dark/account" homeHref="/en/dark" cartHref="/en/dark/cart" /> : <CartAwareHomeNav locale="en" homeHref="/en" cartHref="/en/cart" />}</div>
  </div>;
}

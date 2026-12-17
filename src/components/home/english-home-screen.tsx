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
  const root = dark ? "/en/dark" : "/en";
  return <div className={styles.screen} lang="en" dir="ltr" data-theme={theme}>
    <div className={styles.blob} aria-hidden="true" />
    <div className={styles.top}>
      <HomeHeader locale="en" addressHref={dark ? "/en/dark/account/addresses?from=home" : "/en/account/addresses?from=home"} address="Home · Example District" notificationsHref={dark ? "/en/dark/notifications" : "/en/notifications"} searchHref={dark ? "/en/dark/search" : "/en/search"} filtersHref={dark ? "/en/dark/categories" : "/en/categories"} />
    </div>
    <main className={styles.scroll} aria-label="Home" tabIndex={0}>
      <div className={styles.content}>
        <HomeRestaurants locale="en" root={root} />
        <h2>Demo preview</h2>
        <div className={styles.preview}>
          <HomeDeals locale="en" root={root} />
          <CategoryStrip locale="en" root={root} />
          <PopularDishes locale="en" theme={theme} cartHref={dark ? "/en/dark/cart" : "/en/cart"} seeAllHref={dark ? "/en/dark/categories" : "/en/categories"} />
          <DecideForMe locale="en" root={root} />
          <HomeKitchens locale="en" root={root} />
        </div>
      </div>
    </main>
    <div className={styles.bottom}>{dark ? <CartAwareHomeNav locale="en" theme="dark" ordersHref="/en/dark/orders" accountHref="/en/dark/account" homeHref="/en/dark" cartHref="/en/dark/cart" /> : <CartAwareHomeNav locale="en" homeHref="/en" cartHref="/en/cart" />}</div>
  </div>;
}

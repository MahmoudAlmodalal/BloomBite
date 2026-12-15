import { CategoryStrip } from "./category-strip";
import { HomeDeals } from "./home-deals";
import { DecideForMe, HomeKitchens } from "./home-discovery";
import { HomeHeader } from "./home-header";
import { CartAwareHomeNav } from "./cart-aware-home-nav";
import { HomeRestaurants } from "./home-restaurants";
import { PopularDishes } from "./popular-dishes";
import styles from "@/app/home-screen.module.css";

const root = "/ar/dark";
export function DarkArHome({ categories, results, product, restaurant, cart, notifications, orders, account }: { categories?: string; results?: string; product?: string; restaurant?: string; cart?: string; notifications?: string; orders?: string; account?: string }) {
  return <div className={styles.screen} lang="ar" dir="rtl" data-theme="dark">
    <div className={styles.blob} aria-hidden="true"/>
    <div className={styles.top}><HomeHeader addressHref={`${root}/account/addresses?from=home`} address="البيت – حي الرمال، شارع الشهداء" hasNotifications searchHref={`${root}/search`} filtersHref={categories} notificationsHref={notifications}/></div>
    <main className={styles.scroll} aria-label="الرئيسية" tabIndex={0}><div className={styles.content}>
      <HomeDeals titleHref="/ar/dark/account/coupons" remaining={["02","14","36"]} orderHref={results}/><CategoryStrip categoryHref={results} seeAllHref={categories}/>
      <PopularDishes seeAllHref={categories} dishHref={product} cartHref={cart}/><DecideForMe decideHref={results}/>
      <HomeKitchens kitchenHref={restaurant}/><HomeRestaurants restaurantHref={restaurant}/>
    </div></main>
    <div className={styles.bottom}><CartAwareHomeNav theme="dark" cartHref={cart || ""} ordersHref={orders} accountHref={account}/></div>
  </div>;
}

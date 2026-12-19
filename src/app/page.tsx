import { CategoryStrip } from "@/components/home/category-strip";
import { HomeDeals } from "@/components/home/home-deals";
import { DecideForMe, HomeKitchens } from "@/components/home/home-discovery";
import { HomeHeader } from "@/components/home/home-header";
import { CartAwareHomeNav } from "@/components/home/cart-aware-home-nav";
import { HomeRestaurants } from "@/components/home/home-restaurants";
import { PopularDishes } from "@/components/home/popular-dishes";
import styles from "./home-screen.module.css";

export default function Home() {
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <div className={styles.blob} aria-hidden="true" />
      <div className={styles.top}>
        <HomeHeader addressHref="/account/addresses" searchHref="/search" />
      </div>
      <main className={styles.scroll} aria-label="الرئيسية" tabIndex={0}>
        <div className={styles.content}>
          <HomeRestaurants />
          <h2>معاينة تجريبية</h2>
          <div className={styles.preview}>
            <HomeDeals />
            <CategoryStrip />
            <PopularDishes cartHref="/cart" seeAllHref="/categories" />
            <DecideForMe />
            <HomeKitchens />
          </div>
        </div>
      </main>
      <div className={styles.bottom}><CartAwareHomeNav /></div>
    </div>
  );
}

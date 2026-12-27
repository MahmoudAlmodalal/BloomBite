import { Suspense } from "react";
import { CategoryStrip } from "@/components/home/category-strip";
import { CuratedPicks } from "@/components/home/curated-picks";
import { HomeBanners } from "@/components/home/home-banners";
import { HomeDeals } from "@/components/home/home-deals";
import { DecideForMe, HomeKitchens } from "@/components/home/home-discovery";
import { HomeHeader } from "@/components/home/home-header";
import { CartAwareHomeNav } from "@/components/home/cart-aware-home-nav";
import { HomeRestaurants } from "@/components/home/home-restaurants";
import { PopularDishes } from "@/components/home/popular-dishes";
import { parsePreview } from "@/lib/qa-preview";
import styles from "@/app/home-screen.module.css";

type SearchParams = Promise<{ preview?: string | string[] }>;

async function HomePreview({ searchParams }: { searchParams?: SearchParams }) {
  const params = (await searchParams) ?? {};
  if (!parsePreview(params.preview)) return null;
  return (
    <>
      <h2>معاينة تجريبية</h2>
      <div className={styles.preview}>
        <HomeDeals />
        <PopularDishes cartHref="/cart" seeAllHref="/categories" />
        <DecideForMe />
        <HomeKitchens />
      </div>
    </>
  );
}

export default function Home({ searchParams }: { searchParams?: SearchParams }) {
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <div className={styles.blob} aria-hidden="true" />
      <div className={styles.top}>
        <HomeHeader addressHref="/account/addresses" searchHref="/search" filtersHref="/categories" notificationsHref="/inbox" />
      </div>
      <main className={styles.scroll} aria-label="الرئيسية" tabIndex={0}>
        <div className={styles.content}>
          <HomeBanners locale="ar" root="" />
          <HomeRestaurants />
          <CuratedPicks />
          <CategoryStrip />
          <Suspense fallback={null}>
            <HomePreview searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
      <div className={styles.bottom}><CartAwareHomeNav /></div>
    </div>
  );
}

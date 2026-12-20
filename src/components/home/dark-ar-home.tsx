import { Suspense } from "react";
import { CategoryStrip } from "./category-strip";
import { CuratedPicks } from "./curated-picks";
import { HomeBanners } from "./home-banners";
import { HomeDeals } from "./home-deals";
import { DecideForMe, HomeKitchens } from "./home-discovery";
import { HomeHeader } from "./home-header";
import { CartAwareHomeNav } from "./cart-aware-home-nav";
import { HomeRestaurants } from "./home-restaurants";
import { PopularDishes } from "./popular-dishes";
import { parsePreview } from "@/lib/featured";
import styles from "@/app/home-screen.module.css";

const root = "/ar/dark";
type PreviewSearchParams = Promise<{ preview?: string | string[] }>;

async function DarkArPreview({
  categories,
  cart,
  searchParams,
}: {
  categories?: string;
  cart?: string;
  searchParams?: PreviewSearchParams;
}) {
  const params = (await searchParams) ?? {};
  if (!parsePreview(params.preview)) return null;
  return (
    <>
      <h2>معاينة تجريبية</h2>
      <div className={styles.preview}>
        <HomeDeals root={root}/>
        <PopularDishes seeAllHref={categories} theme="dark" cartHref={cart ?? `${root}/cart`}/>
        <DecideForMe root={root}/>
        <HomeKitchens root={root}/>
      </div>
    </>
  );
}

export function DarkArHome({
  categories,
  cart,
  notifications,
  orders,
  account,
  preview = false,
  previewSearchParams,
}: {
  categories?: string;
  cart?: string;
  notifications?: string;
  orders?: string;
  account?: string;
  preview?: boolean;
  previewSearchParams?: PreviewSearchParams;
}) {
  return <div className={styles.screen} lang="ar" dir="rtl" data-theme="dark">
    <div className={styles.blob} aria-hidden="true"/>
    <div className={styles.top}><HomeHeader addressHref={`${root}/account/addresses`} searchHref={`${root}/search`} filtersHref={categories} notificationsHref={notifications}/></div>
    <main className={styles.scroll} aria-label="الرئيسية" tabIndex={0}><div className={styles.content}>
      <HomeBanners locale="ar" root={root}/>
      <HomeRestaurants root={root}/>
      <CuratedPicks root={root}/>
      <CategoryStrip root={root}/>
      {preview ? (
        <>
          <h2>معاينة تجريبية</h2>
          <div className={styles.preview}>
            <HomeDeals root={root}/>
            <PopularDishes seeAllHref={categories} theme="dark" cartHref={cart ?? `${root}/cart`}/>
            <DecideForMe root={root}/>
            <HomeKitchens root={root}/>
          </div>
        </>
      ) : previewSearchParams ? (
        <Suspense fallback={null}>
          <DarkArPreview categories={categories} cart={cart} searchParams={previewSearchParams}/>
        </Suspense>
      ) : null}
    </div></main>
    <div className={styles.bottom}><CartAwareHomeNav theme="dark" cartHref={cart || ""} ordersHref={orders} accountHref={account}/></div>
  </div>;
}

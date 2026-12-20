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
import { parsePreview } from "@/lib/featured";
import styles from "@/app/home-screen.module.css";

type PreviewSearchParams = Promise<{ preview?: string | string[] }>;

async function EnglishPreview({
  theme,
  root,
  searchParams,
}: {
  theme: "light" | "dark";
  root: string;
  searchParams?: PreviewSearchParams;
}) {
  const params = (await searchParams) ?? {};
  if (!parsePreview(params.preview)) return null;
  const dark = theme === "dark";
  return (
    <>
      <h2>Demo preview</h2>
      <div className={styles.preview}>
        <HomeDeals locale="en" root={root} />
        <PopularDishes locale="en" theme={theme} cartHref={dark ? "/en/dark/cart" : "/en/cart"} seeAllHref={dark ? "/en/dark/categories" : "/en/categories"} />
        <DecideForMe locale="en" root={root} />
        <HomeKitchens locale="en" root={root} />
      </div>
    </>
  );
}

export function EnglishHomeScreen({
  theme = "light",
  preview = false,
  previewSearchParams,
}: {
  theme?: "light" | "dark";
  preview?: boolean;
  previewSearchParams?: PreviewSearchParams;
}) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  return <div className={styles.screen} lang="en" dir="ltr" data-theme={theme}>
    <div className={styles.blob} aria-hidden="true" />
    <div className={styles.top}>
      <HomeHeader locale="en" addressHref={`${root}/account/addresses`} notificationsHref={dark ? "/en/dark/notifications" : "/en/notifications"} searchHref={dark ? "/en/dark/search" : "/en/search"} filtersHref={dark ? "/en/dark/categories" : "/en/categories"} />
    </div>
    <main className={styles.scroll} aria-label="Home" tabIndex={0}>
      <div className={styles.content}>
        <HomeBanners locale="en" root={root} />
        <HomeRestaurants locale="en" root={root} />
        <CuratedPicks locale="en" root={root} />
        <CategoryStrip locale="en" root={root} />
        {preview ? (
          <>
            <h2>Demo preview</h2>
            <div className={styles.preview}>
              <HomeDeals locale="en" root={root} />
              <PopularDishes locale="en" theme={theme} cartHref={dark ? "/en/dark/cart" : "/en/cart"} seeAllHref={dark ? "/en/dark/categories" : "/en/categories"} />
              <DecideForMe locale="en" root={root} />
              <HomeKitchens locale="en" root={root} />
            </div>
          </>
        ) : previewSearchParams ? (
          <Suspense fallback={null}>
            <EnglishPreview theme={theme} root={root} searchParams={previewSearchParams} />
          </Suspense>
        ) : null}
      </div>
    </main>
    <div className={styles.bottom}>{dark ? <CartAwareHomeNav locale="en" theme="dark" ordersHref="/en/dark/orders" accountHref="/en/dark/account" homeHref="/en/dark" cartHref="/en/dark/cart" /> : <CartAwareHomeNav locale="en" homeHref="/en" cartHref="/en/cart" />}</div>
  </div>;
}

import Link from "next/link";
import { Suspense } from "react";
import { getMenu } from "@/lib/catalog";
import { CatalogFailure } from "./catalog-failure";
import { CatalogMenu } from "./catalog-menu";
import styles from "./catalog-page.module.css";

type Props = {
  params: Promise<{ slug: string }>;
  lang: "ar" | "en";
  homeHref: string;
  dark: boolean;
};

export function CatalogPage(props: Props) {
  const { lang, homeHref, dark } = props;
  const en = lang === "en";
  return (
    <div lang={lang} dir={en ? "ltr" : "rtl"} data-theme={dark ? "dark" : "light"} className={styles.page}>
      <Suspense fallback={
        <div className={styles.loading}>
          <Link prefetch={false} href={homeHref}>{en ? "Back to restaurants" : "العودة إلى المطاعم"}</Link>
          <p role="status">{en ? "Loading menu…" : "جارٍ تحميل القائمة…"}</p>
        </div>
      }>
        <RestaurantMenu {...props} />
      </Suspense>
    </div>
  );
}

async function RestaurantMenu({ params, lang, homeHref, dark }: Props) {
  const { slug } = await params;
  const result = await getMenu(slug);
  if (result.status !== "ok") {
    return <CatalogFailure lang={lang} homeHref={homeHref} missing={result.status === "missing"} />;
  }
  return <CatalogMenu key={result.data.id} menu={result.data} lang={lang} homeHref={homeHref} dark={dark} />;
}

import Link from "next/link";
import { Suspense } from "react";
import { getMenu } from "@/lib/catalog";
import { CatalogFailure } from "./catalog-failure";
import { CatalogMenu } from "./catalog-menu";
import styles from "./catalog-page.module.css";

type Props = {
  params: Promise<{ slug: string }>;
  lang: "ar" | "en";
  dark: boolean;
};

export function CatalogPage(props: Props) {
  const { lang, dark } = props;
  const roots = dark ? { ar: "/ar/dark", en: "/en/dark" } : { ar: "", en: "/en" };
  const homeHref = roots[lang] || "/";
  const en = lang === "en";
  return (
    <div lang={lang} dir={en ? "ltr" : "rtl"} data-theme={dark ? "dark" : "light"} className={styles.page}>
      <Suspense fallback={
        <div className={styles.loading}>
          <Link prefetch={false} href={homeHref}>{en ? "Back to restaurants" : "العودة إلى المطاعم"}</Link>
          <p role="status">{en ? "Loading menu…" : "جارٍ تحميل القائمة…"}</p>
        </div>
      }>
        <RestaurantMenu {...props} homeHref={homeHref} alternateRoot={roots[en ? "ar" : "en"]} />
      </Suspense>
    </div>
  );
}

async function RestaurantMenu({ params, lang, homeHref, dark, alternateRoot }: Props & {
  homeHref: string;
  alternateRoot: string;
}) {
  const { slug } = await params;
  const result = await getMenu(slug);
  if (result.status !== "ok") {
    return <CatalogFailure lang={lang} homeHref={homeHref} missing={result.status === "missing"} />;
  }
  return <CatalogMenu key={result.data.id} menu={result.data} lang={lang} homeHref={homeHref}
    alternateRoot={alternateRoot} dark={dark} />;
}

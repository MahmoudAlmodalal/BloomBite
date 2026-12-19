import Link from "next/link";
import { Suspense } from "react";
import { getAvailability, getMenu, getProduct } from "@/lib/catalog";
import { CatalogFailure } from "./catalog-failure";
import { CatalogMenu } from "./catalog-menu";
import { CatalogProduct } from "./catalog-product";
import styles from "./catalog-page.module.css";

export type CatalogRoute = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ dish?: string | string[]; section?: string | string[] }>;
};

type Props = CatalogRoute & {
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

async function RestaurantMenu({ params, searchParams, lang, homeHref, dark, alternateRoot }: Props & {
  homeHref: string;
  alternateRoot: string;
}) {
  const [{ slug }, { dish, section }] = await Promise.all([params, searchParams]);
  const result = await getMenu(slug);
  if (result.status !== "ok") {
    return <CatalogFailure lang={lang} homeHref={homeHref} missing={result.status === "missing"} />;
  }
  if (dish !== undefined) {
    const menu = result.data;
    const selected = menu.sections.find(s => s.id === section);
    const path = `/restaurants/${menu.slug}`;
    const back = (homeHref === "/" ? "" : homeHref) + path + (selected ? `?section=${selected.id}` : "");
    const visible = menu.sections.some(s => s.items.some(item => item.id === dish));
    const product = visible && typeof dish === "string" ? await getProduct(menu.id, dish) : null;
    if (product?.status !== "ok") {
      return <CatalogFailure lang={lang} homeHref={back} missing={product?.status !== "failed"} dish />;
    }
    const alternate = alternateRoot + path + `?dish=${product.data.id}` + (selected ? `&section=${selected.id}` : "");
    return <CatalogProduct key={product.data.id + product.data.revision} product={product.data}
      lang={lang} root={homeHref === "/" ? "" : homeHref} slug={menu.slug} back={back} alternate={alternate} restaurant={menu.name[lang]} />;
  }
  const status = await getAvailability(result.data.id);
  if (status.status === "missing") {
    return <CatalogFailure lang={lang} homeHref={homeHref} missing />;
  }
  return <CatalogMenu key={result.data.id} menu={result.data} lang={lang} homeHref={homeHref}
    availability={status.status === "ok" ? status.data : null}
    alternateRoot={alternateRoot} dark={dark} />;
}

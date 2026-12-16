import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { findDemoItems } from "@/lib/demo-search";
import { CategoriesGlyph, type CategoriesGlyphName } from "./categories-glyph";
import styles from "./categories.module.css";

const home = "/bloombite/home/";
const local = "/bloombite/categories/";
const categories = [
  { ar: "البيتزا", en: "Pizza", query: { ar: "بيتزا", en: "Pizza" }, photo: home + "offer-pizza.jpg", icon: "pizza" },
  { ar: "البرجر", en: "Burgers", query: { ar: "برجر", en: "Burger" }, photo: home + "popular-burger.jpg", icon: "burger" },
  { ar: "رامن", en: "Ramen", query: { ar: "رامن", en: "Ramen" }, photo: home + "restaurant-ramen.png", icon: "drum" },
  { ar: "أكلات عربية", en: "Arabic food", photo: local + "arabic-meals.jpg", icon: "leaf" },
  { ar: "باستا", en: "Pasta", query: { ar: "باستا", en: "Pasta" }, photo: home + "popular-pasta.jpg", icon: "noodle" },
  { ar: "سلطات صحية", en: "Healthy salads", photo: home + "restaurant-green-bowl.png", icon: "bowl" },
  { ar: "حلويات", en: "Desserts", photo: local + "dessert.jpg", icon: "cake" },
  { ar: "مشروبات", en: "Drinks", photo: local + "drinks.jpg", icon: "cup" },
  { ar: "مقبلات", en: "Appetizers", photo: local + "starters.jpg", icon: "taco" },
] as const satisfies readonly ({ ar: string; en: string; query?: Record<Locale, string>; photo: string; icon: CategoriesGlyphName })[];

type Locale = "ar" | "en";
type SearchHref = (term: string) => string;

function CategoryLink({ href, className, children, dir }: { href?: string; className: string; children: ReactNode; dir?: "ltr" | "rtl" }) {
  return href ? <Link className={className} href={href} dir={dir}>{children}</Link> : <div className={className} dir={dir}>{children}</div>;
}

export function CategorySources({ searchHref, locale }: { searchHref: SearchHref; locale: Locale }) {
  const en = locale === "en";
  return <div className={styles.sources}>
    <CategoryLink className={styles.source} href={searchHref(en ? "Ramen" : "رامن")}><span className={styles.sourceIcon}><CategoriesGlyph name="store" /></span><span><strong>{en ? "Restaurant" : "مطعم"}</strong><small>{en ? "Samboro Ramen" : "سامبورو رامن"}</small></span></CategoryLink>
    <CategoryLink className={styles.source} href={searchHref(en ? "Home Kitchen" : "أكلات بيت")}><span className={styles.sourceIcon}><CategoriesGlyph name="pot" /></span><span><strong>{en ? "Home kitchen" : "مطبخ منزلي"}</strong><small>{en ? "Homemade veggie pizza" : "بيتزا خضار منزلية"}</small></span></CategoryLink>
  </div>;
}

export function CategoryBanner({ burgerHref, locale }: { burgerHref: string; locale: Locale }) {
  const en = locale === "en";
  return <Link className={styles.banner} href={burgerHref}>
    <Image src={home + "popular-burger.jpg"} alt="" fill sizes="(min-width: 768px) 1200px, 390px" />
    <span className={styles.shade} aria-hidden="true" />
    <span className={styles.bannerCopy}>
      <span className={styles.tag}>{en ? "Demo pick" : "من القائمة التجريبية"}</span>
      <strong>{en ? "Classic Burger" : "برجر كلاسيك"}</strong>
      <span className={styles.order}>{en ? "View burger" : "عرض البرجر"}<CategoriesGlyph name="order" /></span>
    </span>
  </Link>;
}

export function CategoryCards({ pizzaHref, searchHref, locale }: { pizzaHref: string; searchHref: SearchHref; locale: Locale }) {
  const en = locale === "en";
  return <ul className={styles.cards} aria-label={en ? "Categories" : "الأصناف"}>
    {categories.map((category) => {
      const { icon, photo } = category;
      const query = "query" in category ? category.query[locale] : undefined;
      const count = query ? findDemoItems(query).length : 0;
      const href = query && count ? (icon === "pizza" ? pizzaHref : searchHref(query)) : undefined;
      return <li key={icon}>
        <CategoryLink href={href} className={styles.card}>
          <span className={styles.photo} data-kind={icon}><Image src={photo} alt="" fill sizes="(min-width: 1100px) 190px, 120px" /><span className={styles.cardIcon}><CategoriesGlyph name={icon} /></span></span>
          <span className={styles.cardCopy}><strong>{category[locale]}</strong><small>{href ? en ? `${count} demo ${count === 1 ? "entry" : "entries"}` : `نتائج تجريبية: ${count}` : en ? "Preview only" : "للمعاينة فقط"}</small></span>
        </CategoryLink>
      </li>;
    })}
  </ul>;
}

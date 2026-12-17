import Image from "next/image";
import Link from "next/link";
import { demoSearchHref } from "@/lib/demo-search";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const photoRoot = "/bloombite/home/";
const categories = [
  { id: "pizza", ar: "بيتزا", en: "Pizza", photo: "category-pizza.png" },
  { id: "burger", ar: "برجر", en: "Burger", photo: "category-burger.png" },
  { id: "pasta", ar: "باستا", en: "Pasta", photo: "popular-pasta.jpg", round: true },
  { id: "ramen", ar: "رامن", en: "Ramen", photo: "restaurant-ramen.png", round: true },
  { id: "salad", ar: "سلطات", en: "Salads", photo: "restaurant-green-bowl.png" },
] as const;

export function CategoryStrip({ root = "", locale = "ar" }: { root?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const title = en ? "Categories" : "الأصناف";
  const all = en ? "See all categories" : "عرض كل الأصناف";
  return (
    <section className={styles.categories} aria-label={title} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="grid" />{title}</h2>
          <p>{en ? "Browse the demo menu by category" : "تصفّح القائمة التجريبية حسب الصنف"}</p>
        </div>
        <Link className={styles.seeAll} href={`${root}/categories`}>{all}<HomeGlyph name="back" /></Link>
      </div>
      <ul className={styles.categoryList}>
        {categories.map((category) => {
          const active = category.id !== "salad";
          const href = category.id === "pizza" ? `${root}/search/results` : demoSearchHref(root, category[locale]);
          const content = <><Image src={photoRoot + category.photo} width={58} height={58} alt=""
            className={"round" in category ? styles.roundPhoto : undefined} /><span>{category[locale]}</span>
            {!active && <small>{en ? "Preview only" : "للمعاينة فقط"}</small>}</>;
          return <li key={category.id}>
            {active ? <Link className={styles.category} href={href}>{content}</Link> :
              <div className={styles.category}>{content}</div>}
          </li>;
        })}
      </ul>
    </section>
  );
}

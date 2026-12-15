import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const categories = [
  { id: "pizza", label: "بيتزا" },
  { id: "burger", label: "برجر" },
  { id: "fish", label: "سمك", round: true },
  { id: "chicken", label: "دجاج", round: true },
  { id: "shawarma", label: "شاورما", round: true },
] as const;

type Category = (typeof categories)[number]["id"];

type CategoryStripProps = {
  locale?: "ar" | "en";
  categoryHref?: string;
  seeAllHref?: string;
  onCategory?: (category: Category) => void;
  onSeeAll?: () => void;
};

export function CategoryStrip({ categoryHref, seeAllHref, onCategory, onSeeAll, locale = "ar" }: CategoryStripProps) {
  const en = locale === "en";
  const title = en ? "Categories" : "الأصناف";
  const all = en ? "See all categories" : "عرض كل الأصناف";
  const order = en ? [...categories].reverse() : categories;
  return (
    <section className={styles.categories} aria-label={title} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="grid" />{title}</h2>
          <p>{en ? <>Explore your favorite restaurants by<br />category</> : "استكشف مطاعمك المفضلة حسب الصنف"}</p>
        </div>
        {seeAllHref ? <Link className={styles.seeAll} href={seeAllHref}>{all}<HomeGlyph name="back" /></Link> :
          <button className={styles.seeAll} type="button" onClick={onSeeAll} disabled={!onSeeAll}>{all}<HomeGlyph name="back" /></button>}
      </div>
      <ul className={styles.categoryList} dir="ltr">
        {order.map((category) => {
          const content = <><Image src={`/bloombite/home/category-${category.id}.png`} width={58} height={58} alt="" unoptimized
            className={"round" in category ? styles.roundPhoto : undefined} />{en ? category.id[0].toUpperCase() + category.id.slice(1) : category.label}</>;
          return <li key={category.id}>
            {categoryHref ? <Link className={styles.category} dir={en ? "ltr" : "rtl"} href={categoryHref}>{content}</Link> :
              <button className={styles.category} type="button" dir={en ? "ltr" : "rtl"} onClick={onCategory && (() => onCategory(category.id))} disabled={!onCategory}>{content}</button>}
          </li>;
        })}
      </ul>
    </section>
  );
}

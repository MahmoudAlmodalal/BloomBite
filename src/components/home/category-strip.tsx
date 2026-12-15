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
  categoryHref?: string;
  seeAllHref?: string;
  onCategory?: (category: Category) => void;
  onSeeAll?: () => void;
};

export function CategoryStrip({ categoryHref, seeAllHref, onCategory, onSeeAll }: CategoryStripProps) {
  return (
    <section className={styles.categories} aria-label="الأصناف" lang="ar" dir="rtl">
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="grid" />الأصناف</h2>
          <p>استكشف مطاعمك المفضلة حسب الصنف</p>
        </div>
        {seeAllHref ? <Link className={styles.seeAll} href={seeAllHref}>عرض كل الأصناف<HomeGlyph name="back" /></Link> :
          <button className={styles.seeAll} type="button" onClick={onSeeAll} disabled={!onSeeAll}>عرض كل الأصناف<HomeGlyph name="back" /></button>}
      </div>
      <ul className={styles.categoryList} dir="ltr">
        {categories.map((category) => {
          const content = <><Image src={`/bloombite/home/category-${category.id}.png`} width={58} height={58} alt="" unoptimized
            className={"round" in category ? styles.roundPhoto : undefined} />{category.label}</>;
          return <li key={category.id}>
            {categoryHref ? <Link className={styles.category} dir="rtl" href={categoryHref}>{content}</Link> :
              <button className={styles.category} type="button" dir="rtl" onClick={onCategory && (() => onCategory(category.id))} disabled={!onCategory}>{content}</button>}
          </li>;
        })}
      </ul>
    </section>
  );
}

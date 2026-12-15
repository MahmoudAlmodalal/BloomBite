import Image from "next/image";
import Link from "next/link";
import { CategoriesGlyph, type CategoriesGlyphName } from "./categories-glyph";
import styles from "./categories.module.css";

const home = "/bloombite/home/";
const local = "/bloombite/categories/";
const categories = [
  ["البيتزا", 210, home + "offer-pizza.jpg", "pizza", 66], ["البرجر", 180, home + "popular-burger.jpg", "burger", 67], ["وجبات رئيسية", 320, home + "kitchen-grandma.jpg", "drum", 64],
  ["أكلات عربية", 160, local + "arabic-meals.jpg", "leaf", 66], ["مكرونة ونودلز", 95, home + "popular-pasta.jpg", "noodle", 64], ["سلطات صحية", 85, home + "restaurant-green-bowl.png", "bowl", 58],
  ["حلويات", 150, local + "dessert.jpg", "cake", 72], ["مشروبات", 120, local + "drinks.jpg", "cup", 70], ["مقبلات", 110, local + "starters.jpg", "taco", 72],
] as const satisfies readonly (readonly [string, number, string, CategoriesGlyphName, number])[];

export function CategorySources({ resultsHref }: { resultsHref: string }) {
  return <div className={styles.sources}>
    <Link className={styles.source} href={resultsHref}><span className={styles.sourceIcon}><CategoriesGlyph name="store" /></span><span><strong>المطاعم</strong><small>من أفضل مطاعم المدينة</small></span></Link>
    <Link className={styles.source} href={resultsHref}><span className={styles.sourceIcon}><CategoriesGlyph name="pot" /></span><span><strong>أعمال بيت</strong><small>أطباق منزلية بطعم أصيل</small></span></Link>
  </div>;
}

export function CategoryBanner({ restaurantHref }: { restaurantHref: string }) {
  return <>
    <Link className={styles.banner} href={restaurantHref}>
      <Image src={home + "popular-burger.jpg"} alt="" fill sizes="350px" />
      <span className={styles.shade} aria-hidden="true" />
      <span className={styles.bannerCopy}>
        <span className={styles.tag}><CategoriesGlyph name="hot" />الأكثر طلبًا</span>
        <strong>وجبات البرجر</strong><span>من أفضل المطاعم</span>
        <span className={styles.order}>اطلب الآن<CategoriesGlyph name="order" /></span>
      </span>
    </Link>
    <div className={styles.pager} aria-hidden="true"><span /><span /><span /></div>
  </>;
}

export function CategoryCards({ resultsHref }: { resultsHref: string }) {
  return <ul className={styles.cards} dir="ltr" aria-label="الأصناف">
    {categories.map(([label, count, photo, icon, top]) => <li key={label}>
      <Link href={resultsHref} className={styles.card} dir="rtl">
        <span className={styles.photo} data-kind={icon}><Image src={photo} alt="" fill sizes="108px" /></span>
        <span className={styles.cardIcon} data-kind={icon} style={{ top }}><CategoriesGlyph name={icon} /></span>
        <span className={styles.cardCopy}><strong>{label}</strong><small><bdi>+{count}</bdi> طبق</small></span>
      </Link>
    </li>)}
  </ul>;
}

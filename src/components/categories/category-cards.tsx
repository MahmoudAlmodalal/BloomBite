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

type Locale = "ar" | "en";
const enCategoryOrder = [[2, "Main dishes"], [1, "Burgers"], [0, "Pizza"], [5, "Healthy salads"], [4, "Pasta & Noodles"], [3, "Arabic food"], [8, "Appetizers"], [7, "Drinks"], [6, "Desserts"]] as const;

export function CategorySources({ resultsHref, locale = "ar" }: { resultsHref: string; locale?: Locale }) {
  const en = locale === "en";
  return <div className={styles.sources}>
    <Link className={styles.source} href={resultsHref}><span className={styles.sourceIcon}><CategoriesGlyph name="store" /></span><span><strong>{en ? "Restaurants" : "المطاعم"}</strong><small>{en ? "From the city's best restaurants" : "من أفضل مطاعم المدينة"}</small></span></Link>
    <Link className={styles.source} href={resultsHref}><span className={styles.sourceIcon}><CategoriesGlyph name="pot" /></span><span><strong>{en ? "Home kitchens" : "أعمال بيت"}</strong><small>{en ? "Authentic home-style dishes" : "أطباق منزلية بطعم أصيل"}</small></span></Link>
  </div>;
}

export function CategoryBanner({ restaurantHref, locale = "ar" }: { restaurantHref?: string; locale?: Locale }) {
  const en = locale === "en";
  const content = <>
    <Image src={home + "popular-burger.jpg"} alt="" fill sizes="350px" />
    <span className={styles.shade} aria-hidden="true" />
    <span className={styles.bannerCopy}>
      <span className={styles.tag}><CategoriesGlyph name="hot" />{en ? "Most ordered" : "الأكثر طلبًا"}</span>
      <strong>{en ? "Burger meals" : "وجبات البرجر"}</strong><span>{en ? "From the best restaurants" : "من أفضل المطاعم"}</span>
      <span className={styles.order}>{en ? "Order now" : "اطلب الآن"}<CategoriesGlyph name="order" /></span>
    </span>
  </>;
  return <>
    {restaurantHref ? <Link className={styles.banner} href={restaurantHref}>{content}</Link> : <div className={styles.banner}>{content}</div>}
    <div className={styles.pager} aria-hidden="true"><span /><span /><span /></div>
  </>;
}

export function CategoryCards({ resultsHref, locale = "ar" }: { resultsHref: string; locale?: Locale }) {
  const en = locale === "en";
  const cards = en ? enCategoryOrder.map(([index, title]) => {
    const [, count, photo, icon, top] = categories[index]; return [title, count, photo, icon, top] as const;
  }) : categories;
  return <ul className={styles.cards} dir="ltr" aria-label={en ? "Categories" : "الأصناف"}>
    {cards.map(([label, count, photo, icon, top]) => <li key={label}>
      <Link href={resultsHref} className={styles.card} dir={en ? "ltr" : "rtl"}>
        <span className={styles.photo} data-kind={icon}><Image src={photo} alt="" fill sizes="108px" /></span>
        <span className={styles.cardIcon} data-kind={icon} style={{ top }}><CategoriesGlyph name={icon} /></span>
        <span className={styles.cardCopy}><strong>{label}</strong><small>{en ? `${count}+ dishes` : <><bdi>+{count}</bdi> طبق</>}</small></span>
      </Link>
    </li>)}
  </ul>;
}

import Link from "next/link";
import { RestaurantMenuCard, type MenuItem } from "./restaurant-menu-card";
import { RestaurantCartBar, RestaurantChrome, RestaurantCover, RestaurantOverview } from "./restaurant-overview";
import styles from "./restaurant.module.css";

const categories = [
  ["الأكثر طلباً", 93], ["رامن", 63], ["نودلز", 65], ["مقبلات", 80], ["مشروبات", 95],
] as const;

const items: readonly MenuItem[] = [
  { name: "رامن الدجاج", description: "مرق غني، دجاج طري، بيض وبصل أخضر", price: "49 ₪", image: "kitchen-mohammad.jpg", popular: true },
  { name: "رامن ميسو الحار", description: "نودلز بمرق الميسو الحار مع الذرة والخضار", price: "35 ₪", image: "offer-pizza.jpg" },
  { name: "جيوزا الدجاج", description: "٦ قطع محمّرة تُقدّم مع صوص الصويا", price: "40 ₪", image: "kitchen-souad.jpg" },
  { name: "أجنحة دجاج مقرمشة", description: "٦ قطع مقرمشة مع صوص حار خاص", price: "18 ₪", image: "restaurant-wings.jpg" },
];

const englishCategories = [["Most ordered", 120], ["Ramen", 81], ["Noodles", 89], ["Appetizers", 106], ["Drinks", 77]] as const;
const englishItems: readonly MenuItem[] = [
  { ...items[0], name: "Chicken Ramen", description: "Rich broth, tender chicken, egg and green onion", price: "₪49", multiline: true },
  { ...items[1], name: "Spicy Miso Ramen", description: "Noodles in spicy miso broth with corn and veggies", price: "₪35", multiline: true },
  { ...items[2], name: "Chicken Gyoza", description: "6 pan-fried pieces served with soy sauce", price: "₪40" },
  { ...items[3], name: "Crispy Chicken Wings", description: "6 crispy pieces with a special hot sauce", price: "₪18" },
];

export function RestaurantScreen({ backHref = "/", itemHref, cartHref, reviewsHref, aboutHref, theme = "light", locale = "ar" }: { backHref?: string; itemHref?: string; cartHref?: string; reviewsHref?: string; aboutHref?: string; theme?: "light" | "dark"; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const arDark = !en && theme === "dark";
  const menu = en ? "Menu" : "قائمة الطعام";
  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <RestaurantChrome backHref={backHref} locale={locale} dark={theme === "dark"} />
      <main className={styles.scroll} tabIndex={0}>
        <RestaurantCover />
        <div className={styles.sheet}>
          <RestaurantOverview locale={locale} dark={theme === "dark"} reviewsHref={reviewsHref} />
          <div className={styles.menuNav}>
            <div className={styles.tabs}>
              <span aria-current="page">{menu}</span>
              {reviewsHref ? <Link href={reviewsHref}>{en ? "Reviews" : "التقييمات"}</Link> : <button type="button" disabled>{en ? "Reviews" : "التقييمات"}</button>}
              {aboutHref ? <Link href={aboutHref}>{en ? "About" : "عن المطعم"}</Link> : <button type="button" disabled>{en ? "About" : "عن المطعم"}</button>}
            </div>
            <ul className={styles.categoryList} aria-label={en ? "Menu categories" : "أصناف قائمة الطعام"} tabIndex={0}>
              {(en ? englishCategories : categories).map(([name, width], i) => <li key={name} style={{ width }}><button type="button" disabled aria-pressed={i === 0}>{name}</button></li>)}
            </ul>
          </div>
          <section className={styles.menu} aria-label={menu}>
            {(en ? englishItems : items).map((item, index) => <RestaurantMenuCard key={item.name} item={arDark ? { ...item, popular: index === 2 } : item} itemHref={itemHref} locale={locale} dark={theme === "dark"} />)}
          </section>
        </div>
      </main>
      <RestaurantCartBar cartHref={cartHref} locale={locale} dark={theme === "dark"} />
    </div>
  );
}

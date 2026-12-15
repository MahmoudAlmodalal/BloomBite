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

export function RestaurantScreen({ backHref = "/", itemHref, cartHref }: { backHref?: string; itemHref?: string; cartHref?: string }) {
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <RestaurantChrome backHref={backHref} />
      <main className={styles.scroll} tabIndex={0}>
        <RestaurantCover />
        <div className={styles.sheet}>
          <RestaurantOverview />
          <div className={styles.menuNav}>
            <div className={styles.tabs}>
              <span aria-current="page">قائمة الطعام</span>
              <button type="button" disabled>التقييمات</button>
              <button type="button" disabled>عن المطعم</button>
            </div>
            <ul className={styles.categoryList} aria-label="أصناف قائمة الطعام" tabIndex={0}>
              {categories.map(([name, width], i) => <li key={name} style={{ width }}><button type="button" disabled aria-pressed={i === 0}>{name}</button></li>)}
            </ul>
          </div>
          <section className={styles.menu} aria-label="قائمة الطعام">
            {items.map((item) => <RestaurantMenuCard key={item.name} item={item} itemHref={itemHref} />)}
          </section>
        </div>
      </main>
      <RestaurantCartBar cartHref={cartHref} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { RestaurantMenuCard, type MenuItem } from "./restaurant-menu-card";
import styles from "./restaurant.module.css";

const labels = {
  ar: { all: "الكل", ramen: "رامن", sides: "أطباق جانبية" },
  en: { all: "All", ramen: "Ramen", sides: "Sides" },
};
const categories = ["all", "ramen", "sides"] as const;

export function RestaurantMenu({ items, locale }: { items: readonly MenuItem[]; locale: "ar" | "en" }) {
  const en = locale === "en";
  const [selected, setSelected] = useState<(typeof categories)[number]>("all");
  const shown = selected === "all" ? items : items.filter((item) => item.group === selected);
  return <section className={styles.menuSection} aria-labelledby="restaurant-menu-title">
    <header className={styles.menuIntro}>
      <h2 id="restaurant-menu-title">{en ? "Menu preview" : "معاينة القائمة"}</h2>
      <p>{en ? "These dishes are for preview only and can’t be added to the demo cart." : "هاي الأطباق للمعاينة فقط، وما بتنضاف للسلة التجريبية."}</p>
    </header>
    <div className={styles.menuTools}>
      <ul className={styles.categoryList} aria-label={en ? "Menu categories" : "أصناف قائمة الطعام"}>
        {categories.map((key) => <li key={key}><button type="button" aria-pressed={selected === key} onClick={() => setSelected(key)}>{labels[locale][key]}</button></li>)}
      </ul>
      <p className={styles.count} role="status">{en ? `${shown.length} dishes` : `عدد الأطباق: ${shown.length}`}</p>
    </div>
    <div className={styles.menu}>{shown.map((item) => <RestaurantMenuCard key={item.name} item={item} locale={locale} />)}</div>
  </section>;
}

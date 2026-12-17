import Link from "next/link";
import type { MenuItem } from "./restaurant-menu-card";
import { RestaurantCartBar } from "./restaurant-cart-bar";
import { RestaurantMenu } from "./restaurant-menu";
import { RestaurantViewport } from "./restaurant-viewport";
import { RestaurantChrome, RestaurantCover, RestaurantOverview } from "./restaurant-overview";
import styles from "./restaurant.module.css";

const items: readonly MenuItem[] = [
  { name: "رامن الدجاج", description: "مرق غني، دجاج طري، بيض وبصل أخضر", price: 49, group: "ramen" },
  { name: "رامن ميسو الحار", description: "نودلز بمرق الميسو الحار مع الذرة والخضار", price: 35, group: "ramen" },
  { name: "جيوزا الدجاج", description: "٦ قطع محمّرة تُقدّم مع صوص الصويا", price: 40, group: "sides" },
  { name: "أجنحة دجاج مقرمشة", description: "٦ قطع مقرمشة مع صوص حار خاص", price: 18, group: "sides" },
];

const englishItems: readonly MenuItem[] = [
  { ...items[0], name: "Chicken Ramen", description: "Rich broth, tender chicken, egg and green onion" },
  { ...items[1], name: "Spicy Miso Ramen", description: "Noodles in spicy miso broth with corn and veggies" },
  { ...items[2], name: "Chicken Gyoza", description: "6 pan-fried pieces served with soy sauce" },
  { ...items[3], name: "Crispy Chicken Wings", description: "6 crispy pieces with a special hot sauce" },
];

export function RestaurantScreen({ backHref = "/", reviewsHref, aboutHref, theme = "light", locale = "ar" }: { backHref?: string; reviewsHref?: string; aboutHref?: string; theme?: "light" | "dark"; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const prefix = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  return (
    <RestaurantViewport locale={locale} theme={theme} chrome={<RestaurantChrome backHref={backHref} locale={locale} dark={dark} />} dock={<RestaurantCartBar locale={locale} theme={theme} />}>
        <RestaurantCover />
        <div className={styles.sheet}>
          <RestaurantOverview locale={locale} dark={dark} reviewsHref={reviewsHref} searchHref={`${prefix}/search`} />
          {(aboutHref || reviewsHref) && <nav className={styles.tabs} aria-label={en ? "Restaurant sections" : "أقسام المطعم"}>
            <span aria-current="page">{en ? "Menu" : "قائمة الطعام"}</span>
            {reviewsHref && <Link href={reviewsHref}>{en ? "Reviews" : "التقييمات"}</Link>}
            {aboutHref && <Link href={aboutHref}>{en ? "About" : "عن المطعم"}</Link>}
          </nav>}
          <RestaurantMenu items={en ? englishItems : items} locale={locale} />
        </div>
    </RestaurantViewport>
  );
}

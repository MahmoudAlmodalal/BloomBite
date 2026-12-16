import Image from "next/image";
import Link from "next/link";
import { resultCards, resultCardsEnglish } from "@/lib/demo-pizza-results";
import { quickPicks } from "@/lib/demo-quick-picks";
import { DemoAccountPage, demoAccountRoot, type AccountLocale, type AccountTheme } from "./demo-account-page";
import { FavoriteBurgerAction } from "./favorite-burger-action";
import page from "./demo-account-page.module.css";
import styles from "./demo-favorites.module.css";

const preview = {
  alfredo: { ar: "باستا ألفريدو", en: "Pasta Alfredo", photo: "/bloombite/account/pasta-alfredo.jpg" },
  fries: { ar: "بطاطس مقلية", en: "French Fries", photo: "/bloombite/account/french-fries.jpg" },
  chicken: { ar: "برجر دجاج مقرمش", en: "Crispy Chicken Burger", photo: "/bloombite/account/crispy-chicken-burger.jpg" },
};

type DemoDish = { name: string; photo: string; price?: string; action?: "details" | "burger" };

export function DemoFavorites({ locale = "en", theme = "dark", empty = false }: { locale?: AccountLocale; theme?: AccountTheme; empty?: boolean } = {}) {
  const ar = locale === "ar";
  const account = demoAccountRoot(locale, theme);
  const root = account.slice(0, -"/account".length);
  const [pepperoni, margherita] = ar ? resultCards : resultCardsEnglish;
  const groups: { title: string; dishes: DemoDish[] }[] = [
    { title: ar ? "بيتزا وباستا" : "Pizza & pasta", dishes: [
      { name: margherita.name, photo: margherita.photo, price: margherita.price, action: "details" },
      { name: pepperoni.name, photo: pepperoni.photo },
      { name: preview.alfredo[locale], photo: preview.alfredo.photo },
    ] },
    { title: ar ? "برجر ومقبلات" : "Burgers & sides", dishes: [
      { name: quickPicks.burger.name[locale], photo: quickPicks.burger.photo, price: quickPicks.burger.unitPrice.toFixed(2), action: "burger" },
      { name: preview.chicken[locale], photo: preview.chicken.photo },
      { name: preview.fries[locale], photo: preview.fries.photo },
    ] },
  ];
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "المفضلة" : "Favorites"} back={empty ? `${account}/favorites` : account} view="demo-favorites">
    <div className={page.notice}>
      <strong>{empty ? (ar ? "مثال على قائمة فارغة" : "Empty-list preview") : (ar ? "مفضلة تجريبية" : "Sample favorites")}</strong>
      {ar ? "هذه قائمة للعرض فقط. لا يتم حفظ المفضلة في النسخة التجريبية." : "This is a preview. Favorites aren’t saved in the demo."}
    </div>
    {empty ? <div className={styles.empty}>
      <h2>{ar ? "لا توجد عناصر في هذا المثال" : "No items in this example"}</h2>
      <Link className={page.action} href={`${root}/categories?from=favorites-empty`}>{ar ? "تصفّح الأصناف" : "Browse categories"}</Link>
    </div> : <div className={styles.groups}>
      {groups.map(group => <section className={styles.group} key={group.title}>
        <h2>{group.title}</h2>
        <ul className={styles.dishes}>
          {group.dishes.map(dish => <li key={dish.name} className={styles.card}>
            <div className={styles.photo}><Image src={dish.photo} alt="" fill sizes="(max-width: 359px) 240px, (max-width: 767px) 190px, 200px" /></div>
            <div className={styles.copy}>
              <h3>{dish.name}</h3>
              {dish.price && <bdi dir="ltr" className={styles.price}>₪{dish.price}</bdi>}
              {dish.action === "details" ? <Link className={page.action} href={`${root}/product?from=favorites`} aria-label={`${ar ? "عرض التفاصيل" : "View details"}: ${dish.name}`}>{ar ? "عرض التفاصيل" : "View details"}</Link> :
                dish.action === "burger" ? <FavoriteBurgerAction locale={locale} theme={theme} cartHref={`${root}/cart`} /> :
                <span className={styles.preview}>{ar ? "للمعاينة فقط" : "Preview only"}</span>}
            </div>
          </li>)}
        </ul>
      </section>)}
    </div>}
  </DemoAccountPage>;
}

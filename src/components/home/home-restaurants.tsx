import Link from "next/link";
import Image from "next/image";
import { searchCatalog } from "@/lib/demo-search";
import { DiscoveryHeading } from "./home-discovery";
import { DiscoveryGlyph } from "./home-discovery-glyph";
import styles from "./home-restaurants.module.css";

const previews = [
  { id: "wings", name: { en: "Crispy Wings", ar: "كرسبي وينغز" }, description: { en: "Chicken · Fast food", ar: "دجاج • وجبات سريعة" }, photo: "/bloombite/home/restaurant-wings.jpg" },
  { id: "green-bowl", name: { en: "Green Bowl", ar: "جرين بول" }, description: { en: "Salads", ar: "سلطات" }, photo: "/bloombite/home/restaurant-green-bowl.png" },
] as const;

export function HomeRestaurants({ root = "", locale = "ar" }: { root?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const title = en ? "Restaurant previews" : "معاينة المطاعم";
  const ramen = searchCatalog.find((item) => item.id === "samboro");
  return (
    <section className={styles.restaurants} aria-label={title}>
      <DiscoveryHeading title={title} caption={en ? "Browse sample menus and restaurants" : "تصفّح قوائم ومطاعم تجريبية"} icon={<DiscoveryGlyph name="store" />} />
      {ramen?.action.type === "details" && <article className={styles.card}>
        <div className={styles.photo}><Image src={ramen.photo} fill sizes="(min-width: 768px) 31vw, 390px" alt="" /></div>
        <div className={styles.copy}><h3><Link className={styles.open} href={`${root}${ramen.action.page}?from=home`}>{ramen.name[locale]}</Link></h3>
          <p>{en ? "Japanese ramen and noodles" : "رامن ونودلز يابانية"}</p>
          <span className={styles.view}>{en ? "View demo menu" : "عرض القائمة التجريبية"}</span>
        </div>
      </article>}
      {previews.map((restaurant) => <article className={styles.card} key={restaurant.id}>
        <div className={styles.photo}><Image src={restaurant.photo} fill sizes="(min-width: 768px) 31vw, 390px" alt="" /></div>
        <div className={styles.copy}><h3>{restaurant.name[locale]}</h3>
          <p>{restaurant.description[locale]}</p>
          <span className={styles.preview}>{en ? "Preview only" : "للمعاينة فقط"}</span>
        </div>
      </article>)}
    </section>
  );
}

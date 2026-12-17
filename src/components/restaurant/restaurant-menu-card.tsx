import styles from "./restaurant.module.css";

export type MenuItem = { name: string; description: string; price: number; group: "ramen" | "sides" };

export function RestaurantMenuCard({ item, locale }: { item: MenuItem; locale: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <article className={styles.menuCard}>
      <div className={styles.cardTop}>
        <span>{item.group === "ramen" ? (en ? "Ramen" : "رامن") : (en ? "Sides" : "أطباق جانبية")}</span>
        <bdi dir="ltr">₪{item.price.toFixed(2)}</bdi>
      </div>
      <h3>{item.name}</h3>
      <p>{item.description}</p>
    </article>
  );
}

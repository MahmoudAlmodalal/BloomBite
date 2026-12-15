import Image from "next/image";
import Link from "next/link";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export type MenuItem = { name: string; description: string; price: string; image: string; popular?: boolean; multiline?: boolean };

export function RestaurantMenuCard({ item, itemHref, locale = "ar", dark = false }: { item: MenuItem; dark?: boolean; itemHref?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <article className={styles.menuCard} data-wrap={item.multiline === true}>
      <div className={styles.menuPhoto}>
        <Image src={`/bloombite/home/${item.image}`} fill alt="" sizes="96px" />
        {item.popular && !en && <span className={styles.menuBadge}><RestaurantGlyph dark={dark} locale={locale} name="flame" />الأكثر طلباً</span>}
      </div>
      {item.popular && en && <span className={styles.menuBadge}><RestaurantGlyph dark={dark} locale={locale} name="flame" />Most ordered</span>}
      <div className={styles.menuCopy}>
        <h3>{itemHref ? <Link className={styles.menuLink} href={itemHref}>{item.name}</Link> : item.name}</h3>
        <p>{item.description}</p>
        <div className={styles.priceRow}>
          <strong dir="ltr">{item.price}</strong>
          {itemHref ? <Link href={itemHref} className={styles.add} aria-label={`${en ? "Add" : "أضف"} ${item.name}`}><RestaurantGlyph dark={dark} locale={locale} name="add" /></Link> :
            <button className={styles.add} type="button" disabled aria-label={`${en ? "Add" : "أضف"} ${item.name}`}><RestaurantGlyph dark={dark} locale={locale} name="add" /></button>}
        </div>
      </div>
    </article>
  );
}

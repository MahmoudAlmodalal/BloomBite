import Image from "next/image";
import Link from "next/link";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export type MenuItem = { name: string; description: string; price: string; image: string; popular?: boolean };

export function RestaurantMenuCard({ item, itemHref }: { item: MenuItem; itemHref?: string }) {
  return (
    <article className={styles.menuCard}>
      <div className={styles.menuPhoto}>
        <Image src={`/bloombite/home/${item.image}`} fill alt="" sizes="96px" />
        {item.popular && <span className={styles.menuBadge}><RestaurantGlyph name="flame" />الأكثر طلباً</span>}
      </div>
      <div className={styles.menuCopy}>
        <h3>{itemHref ? <Link className={styles.menuLink} href={itemHref}>{item.name}</Link> : item.name}</h3>
        <p>{item.description}</p>
        <div className={styles.priceRow}>
          <strong dir="ltr">{item.price}</strong>
          {itemHref ? <Link href={itemHref} className={styles.add} aria-label={`أضف ${item.name}`}><RestaurantGlyph name="add" /></Link> :
            <button className={styles.add} type="button" disabled aria-label={`أضف ${item.name}`}><RestaurantGlyph name="add" /></button>}
        </div>
      </div>
    </article>
  );
}

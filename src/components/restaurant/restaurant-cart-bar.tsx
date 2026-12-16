"use client";

import Link from "next/link";
import { cartTotals, demoCartScope, useDemoCart } from "@/lib/demo-cart";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantCartBar({ locale, theme }: { locale: "ar" | "en"; theme: "light" | "dark" }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const prefix = en ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const items = useDemoCart(demoCartScope(locale, theme));
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const { total } = cartTotals(items);
  return (
    <aside className={styles.cartDock} aria-label={en ? "Demo cart" : "السلة التجريبية"}>
      <Link href={`${prefix}/cart`} className={styles.cartBar}>
        <span className={styles.cartIcon}><RestaurantGlyph dark={dark} locale={locale} name="bag" /></span>
        <span className={styles.cartCopy}><strong>{en ? "View cart" : "عرض السلة"}</strong><span>{count
          ? (en ? `${count} ${count === 1 ? "item" : "items"}` : `عدد الأصناف: ${count}`)
          : (en ? "Cart is empty" : "السلة فاضية")}</span></span>
        {count > 0 && <span className={styles.cartAmount}><small>{en ? "Demo total" : "إجمالي تجريبي"}</small><bdi dir="ltr">₪{total.toFixed(2)}</bdi></span>}
      </Link>
      <span className={styles.indicator} aria-hidden="true" />
    </aside>
  );
}

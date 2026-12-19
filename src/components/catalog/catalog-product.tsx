"use client";

import Link from "next/link";
import { useState } from "react";
import type { Product } from "@/lib/catalog";
import { Availability, CatalogImage } from "./catalog-menu";
import styles from "./catalog-menu.module.css";

type Props = {
  product: Product;
  lang: "ar" | "en";
  back: string;
  alternate: string;
  restaurant: string;
};

export function CatalogProduct({ product, lang, back, alternate, restaurant }: Props) {
  const [quantity, setQuantity] = useState(1);
  const en = lang === "en";
  const { amount, currency } = product.price;
  const cents = Number(amount.replace(".", "")) * quantity;
  const total = Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");

  return (
    <main className={styles.menu} data-dish-id={product.id}>
      <nav className={styles.nav}>
        <Link href={back} prefetch={false}>
          <span aria-hidden="true">{en ? "←" : "→"}</span> {en ? "Back to menu" : "العودة إلى القائمة"}
        </Link>
        <Link href={alternate} lang={en ? "ar" : "en"} prefetch={false}>{en ? "العربية" : "English"}</Link>
      </nav>
      <div className={styles.product}>
        <CatalogImage className={styles.hero} src={product.image_url} alt="" />
        <div>
          <p>{restaurant}</p>
          <h1>{product.name[lang]}</h1>
          <Availability en={en} {...product.availability} />
          <p>{product.description[lang]}</p>
          <bdi className={styles.price} dir="ltr">{amount} {currency}</bdi>
          <div className={styles.row}>
            <strong>{en ? "Quantity" : "الكمية"}</strong>
            <div className={styles.quantity}>
              <button type="button" disabled={quantity === 1} aria-label={en ? "Decrease quantity" : "تقليل الكمية"}
                onClick={() => setQuantity(quantity - 1)}>−</button>
              <span>{quantity}</span>
              <button type="button" disabled={quantity === 99} aria-label={en ? "Increase quantity" : "زيادة الكمية"}
                onClick={() => setQuantity(quantity + 1)}>+</button>
            </div>
          </div>
          <div className={styles.row}>
            <strong>{en ? "Total" : "المجموع"}</strong>
            <output dir="ltr" aria-label={en ? "Total" : "المجموع"}>{total} {currency}</output>
          </div>
          <button className={styles.buy} type="button" disabled>{en ? "Add to cart" : "أضف إلى السلة"}</button>
          <p>{en ? "Ordering is not available yet." : "الطلب غير متاح بعد."}</p>
        </div>
      </div>
    </main>
  );
}

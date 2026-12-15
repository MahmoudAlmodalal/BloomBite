"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addDemoPizza } from "@/lib/demo-cart";
import { ProductGlyph } from "./product-glyph";
import { ProductChoices, ProductExtras, englishDoughs, englishExtras, englishSizes, productDoughs, productExtras, productSizes, type ExtraId } from "./product-options";
import { ProductHero, ProductOverview } from "./product-overview";
import styles from "./product.module.css";

type ProductSize = (typeof productSizes)[number]["id"];
type ProductDough = (typeof productDoughs)[number]["id"];

export function ProductScreen({ locale = "ar", englishCartHref }: { locale?: "ar" | "en"; englishCartHref?: string }) {
  const en = locale === "en";
  const cartHref = en ? englishCartHref ?? "/en/cart" : "/cart";
  const sizes = en ? englishSizes : productSizes;
  const doughs = en ? englishDoughs : productDoughs;
  const addOns = en ? englishExtras : productExtras;
  const quantity = en ? "Quantity" : "الكمية";
  const router = useRouter();
  const [size, setSize] = useState<ProductSize>("medium");
  const [dough, setDough] = useState<ProductDough>("classic");
  const [extras, setExtras] = useState<ExtraId[]>([]);
  const [count, setCount] = useState(1);
  const unitPrice = 22 + productExtras.reduce((total, item) => total + (extras.includes(item.id) ? item.price : 0), 0);
  const total = (unitPrice * count).toFixed(2);

  function toggleExtra(id: ExtraId) {
    setExtras((current) => current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  }

  function addToCart() {
    if (!cartHref) return;
    const sizeLabel = sizes.find((item) => item.id === size)?.label;
    const doughLabel = doughs.find((item) => item.id === dough)?.label;
    const extraLabels = addOns.filter((item) => extras.includes(item.id)).map((item) => item.label);
    const description = [sizeLabel, en ? `${doughLabel} crust` : `عجينة ${doughLabel}`, ...extraLabels].filter(Boolean).join(" • ");
    addDemoPizza({ id: `pizza:${size}:${dough}:${[...extras].sort().join(",")}`, description, unitPrice, quantity: count });
    router.push(cartHref);
  }

  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme="light">
      <main className={styles.scroll} tabIndex={0}>
        <ProductHero backHref={en ? "/en/restaurant" : "/restaurant"} locale={locale} />
        <div className={styles.content}>
          <ProductOverview locale={locale} />
          <ProductChoices label={en ? "Size" : "الحجم"} options={sizes} active={size} onPick={setSize} size />
          <ProductChoices label={en ? "Crust type" : "نوع العجينة"} options={doughs} active={dough} onPick={setDough} />
          <ProductExtras locale={locale} selected={extras} onToggle={toggleExtra} />
          <div className={styles.info}>
            <strong><ProductGlyph name="info" />{en ? "More info" : "معلومات إضافية"}</strong>
            <span className={styles.rule} aria-hidden="true" />
            <span className={styles.calories}><ProductGlyph name="calories" /><span><strong>{en ? "Calories" : "السعرات الحرارية"}</strong><small>{en ? "285 kcal" : "285 كالوري"}</small></span></span>
            <ProductGlyph name="more" />
          </div>
          <div className={styles.reviews}>
            <h2>{en ? "Customer reviews" : "آراء العملاء"} <bdi>(342)</bdi></h2>
            <button type="button" disabled>{en ? "See all" : "عرض الكل"}<ProductGlyph name="reviews" /></button>
          </div>
        </div>
      </main>
      <footer className={styles.dock}>
        <button className={styles.cta} onClick={addToCart} type="button" disabled={!cartHref}>
          <span><strong>{en ? "Add to cart" : "أضف إلى السلة"}</strong><span className={styles.ctaPrice} dir="ltr">{en ? <>{total}<small>₪</small></> : <><small>₪</small>{total}</>}</span></span>
          <ProductGlyph name="cart" />
        </button>
        <div className={styles.quantity} aria-label={quantity}>
          <button aria-label={en ? "Increase quantity" : "زيادة الكمية"} type="button" onClick={() => setCount((value) => value + 1)}><ProductGlyph name="plus" /></button>
          <output aria-label={quantity}>{count}</output>
          <button aria-label={en ? "Decrease quantity" : "تقليل الكمية"} disabled={count <= 1} type="button" onClick={() => setCount((value) => Math.max(1, value - 1))}><ProductGlyph name="minus" /></button>
        </div>
      </footer>
    </div>
  );
}

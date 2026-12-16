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

export function ProductScreen({ locale = "ar", englishCartHref, arabicCartHref, theme = "light" }: { locale?: "ar" | "en"; englishCartHref?: string; arabicCartHref?: string; theme?: "light" | "dark" }) {
  const dark = theme === "dark";
  const en = locale === "en";
  const cartHref = en ? englishCartHref ?? (dark ? undefined : "/en/cart") : dark ? arabicCartHref : "/cart";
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
    addDemoPizza({ id: `pizza:${size}:${dough}:${[...extras].sort().join(",")}`, description, unitPrice, quantity: count }, dark ? (en ? "en-dark" : "ar-dark") : "default");
    router.push(cartHref);
  }

  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme={theme}>
      <main className={styles.scroll} tabIndex={0}>
        <ProductHero backHref={en ? (dark ? "/en/dark/restaurant" : "/en/restaurant") : dark ? "/ar/dark/restaurant" : "/restaurant"} locale={locale} dark={dark} />
        <div className={styles.content}>
          <ProductOverview locale={locale} dark={dark} />
          <ProductChoices label={en ? "Size" : "الحجم"} options={sizes} active={size} onPick={setSize} dark={dark} locale={locale} size />
          <ProductChoices label={en ? "Crust type" : "نوع العجينة"} options={doughs} active={dough} onPick={setDough} dark={dark} locale={locale} />
          <ProductExtras locale={locale} dark={dark} selected={extras} onToggle={toggleExtra} />
          <footer className={styles.dock}>
            <button className={styles.cta} onClick={addToCart} type="button" disabled={!cartHref}>
              <span><strong>{en ? "Add to cart" : "أضف إلى السلة"}</strong><span className={styles.ctaPrice} dir="ltr">{en ? <>{total}<small>₪</small></> : <><small>₪</small>{total}</>}</span></span>
              <ProductGlyph dark={dark} locale={locale} name="cart" />
            </button>
            <div className={styles.quantity} aria-label={quantity}>
              <button aria-label={en ? "Increase quantity" : "زيادة الكمية"} type="button" onClick={() => setCount((value) => value + 1)}><ProductGlyph dark={dark} locale={locale} name="plus" /></button>
              <output aria-label={quantity}>{count}</output>
              <button aria-label={en ? "Decrease quantity" : "تقليل الكمية"} disabled={count <= 1} type="button" onClick={() => setCount((value) => Math.max(1, value - 1))}><ProductGlyph dark={dark} locale={locale} name="minus" /></button>
            </div>
          </footer>
          <div className={styles.info}>
            <strong><ProductGlyph dark={dark} locale={locale} name="info" />{en ? "More info" : "معلومات إضافية"}</strong>
            <span className={styles.rule} aria-hidden="true" />
            <span className={styles.calories}><ProductGlyph dark={dark} locale={locale} name="calories" /><span><strong>{en ? "Calories" : "السعرات الحرارية"}</strong><small>{en ? "285 kcal" : "285 كالوري"}</small></span></span>
            <ProductGlyph dark={dark} locale={locale} name="more" />
          </div>
          <div className={styles.reviews}>
            <h2>{en ? "Customer reviews" : "آراء العملاء"} <bdi>(342)</bdi></h2>
            <button type="button" disabled>{en ? "See all" : "عرض الكل"}<ProductGlyph dark={dark} locale={locale} name="reviews" /></button>
          </div>
        </div>
      </main>
    </div>
  );
}

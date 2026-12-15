"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addDemoPizza } from "@/lib/demo-cart";
import { ProductGlyph } from "./product-glyph";
import { ProductChoices, ProductExtras, productDoughs, productExtras, productSizes, type ExtraId } from "./product-options";
import { ProductHero, ProductOverview } from "./product-overview";
import styles from "./product.module.css";

type ProductSize = (typeof productSizes)[number]["id"];
type ProductDough = (typeof productDoughs)[number]["id"];

export function ProductScreen() {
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
    const sizeLabel = productSizes.find((item) => item.id === size)?.label;
    const doughLabel = productDoughs.find((item) => item.id === dough)?.label;
    const extraLabels = productExtras.filter((item) => extras.includes(item.id)).map((item) => item.label);
    const description = [sizeLabel, `عجينة ${doughLabel}`, ...extraLabels].filter(Boolean).join(" • ");
    addDemoPizza({ id: `pizza:${size}:${dough}:${[...extras].sort().join(",")}`, description, unitPrice, quantity: count });
    router.push("/cart");
  }

  return (
    <div className={styles.screen} dir="rtl" lang="ar" data-theme="light">
      <main className={styles.scroll} tabIndex={0}>
        <ProductHero backHref="/restaurant" />
        <div className={styles.content}>
          <ProductOverview />
          <ProductChoices label="الحجم" options={productSizes} active={size} onPick={setSize} size />
          <ProductChoices label="نوع العجينة" options={productDoughs} active={dough} onPick={setDough} />
          <ProductExtras selected={extras} onToggle={toggleExtra} />
          <div className={styles.info}>
            <strong><ProductGlyph name="info" />معلومات إضافية</strong>
            <span className={styles.rule} aria-hidden="true" />
            <span className={styles.calories}><ProductGlyph name="calories" /><span><strong>السعرات الحرارية</strong><small>285 كالوري</small></span></span>
            <ProductGlyph name="more" />
          </div>
          <div className={styles.reviews}>
            <h2>آراء العملاء <bdi>(342)</bdi></h2>
            <button type="button" disabled>عرض الكل<ProductGlyph name="reviews" /></button>
          </div>
        </div>
      </main>
      <footer className={styles.dock}>
        <button className={styles.cta} onClick={addToCart} type="button">
          <span><strong>أضف إلى السلة</strong><span className={styles.ctaPrice} dir="ltr"><small>₪</small>{total}</span></span>
          <ProductGlyph name="cart" />
        </button>
        <div className={styles.quantity} aria-label="الكمية">
          <button aria-label="زيادة الكمية" type="button" onClick={() => setCount((value) => value + 1)}><ProductGlyph name="plus" /></button>
          <output aria-label="الكمية">{count}</output>
          <button aria-label="تقليل الكمية" disabled={count <= 1} type="button" onClick={() => setCount((value) => Math.max(1, value - 1))}><ProductGlyph name="minus" /></button>
        </div>
      </footer>
    </div>
  );
}

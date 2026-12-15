"use client";

import { useId, useState, type RefObject } from "react";
import styles from "./filters.module.css";

const sortOptions = ["الأكثر طلبًا", "الأعلى تقييمًا", "الأقرب وقت توصيل", "السعر: من الأقل للأعلى"];
const priceOptions = ["أقل من 25", "25–40 ₪", "+40 ₪"];
const ratingOptions = ["+4.5 ★", "+4.0 ★", "الكل"];
const deliveryOptions = ["توصيل مجاني", "عروض وخصومات", "أعمال بيت فقط"];

const englishSort = ["Most ordered", "Top rated", "Fastest delivery", "Price: low to high"];
const englishPrice = ["Under 25", "₪25–40", "₪40+"];
const englishRating = ["+4.5 ★", "+4.0 ★", "All"];
const englishDelivery = ["Free delivery", "Offers & discounts", "Home kitchens only"];

export function FiltersSheet({ dialog, onClose, onApply, locale = "ar", theme = "light" }: { locale?: "ar" | "en"; theme?: "light" | "dark"; dialog: RefObject<HTMLDialogElement | null>; onClose: () => void; onApply: () => void }) {
  const en = locale === "en";
  const [sort, setSort] = useState(0);
  const [price, setPrice] = useState<number | null>(1);
  const [rating, setRating] = useState(0);
  const [delivery, setDelivery] = useState([true, false, false]);
  const prefix = useId();
  function clear() {
    setSort(0); setPrice(null); setRating(2); setDelivery([false, false, false]);
  }
  return (
    <dialog ref={dialog} aria-labelledby={`${prefix}-heading`} className={styles.dialog} lang={locale} data-theme={theme} onClose={onClose}>
      <div className={styles.scrim} aria-hidden="true" onClick={() => dialog.current?.close()} />
      <div className={styles.sheet}>
        <div className={styles.handle} aria-hidden="true" />
        <header className={styles.heading}><h2 id={`${prefix}-heading`}>{en ? "Filter & Sort" : "الفلترة والترتيب"}</h2><button type="button" onClick={clear}>{en ? "Clear all" : "مسح الكل"}</button></header>
        <fieldset className={styles.sort}>
          <legend>{en ? "Sort by" : "ترتيب حسب"}</legend>
          <div>{(en ? englishSort : sortOptions).map((label, i) => <label key={label}>{label}<input type="radio" name={`${prefix}-sort`} checked={i === sort} onChange={() => setSort(i)} /></label>)}</div>
        </fieldset>
        <hr className={styles.separator} />
        <section className={styles.price} aria-labelledby={`${prefix}-price`}>
          <h3 id={`${prefix}-price`}>{en ? "Price range" : "نطاق السعر"}</h3><div className={styles.chips}>{(en ? englishPrice : priceOptions).map((label, i) => <button key={label} type="button" aria-pressed={price === i} onClick={() => setPrice(i)}><bdi>{label}</bdi></button>)}</div>
        </section>
        <section className={styles.rating} aria-labelledby={`${prefix}-rating`}>
          <h3 id={`${prefix}-rating`}>{en ? "Rating" : "التقييم"}</h3><div className={styles.chips}>{(en ? englishRating : ratingOptions).map((label, i) => <button key={label} type="button" aria-pressed={rating === i} onClick={() => setRating(i)}><bdi>{label}</bdi></button>)}</div>
        </section>
        <div className={styles.switches}>
          {(en ? englishDelivery : deliveryOptions).map((label, i) => <label key={label}>{label}<input type="checkbox" role="switch" checked={delivery[i]} onChange={(event) => setDelivery((items) => items.map((item, j) => i === j ? event.target.checked : item))} /></label>)}
        </div>
        <button className={styles.apply} type="button" onClick={onApply} aria-describedby={`${prefix}-demo`}>{en ? "Show 12 results" : "عرض 12 نتيجة"}</button>
        <span id={`${prefix}-demo`} className="sr-only">{en ? "Local demo settings. The sample results do not change." : "إعدادات تجريبية محلية. لا تتغير نتائج لوحة التصميم."}</span>
      </div>
    </dialog>
  );
}

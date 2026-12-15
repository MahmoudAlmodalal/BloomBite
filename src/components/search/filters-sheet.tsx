"use client";

import { useId, useState, type RefObject } from "react";
import styles from "./filters.module.css";

const sortOptions = ["الأكثر طلبًا", "الأعلى تقييمًا", "الأقرب وقت توصيل", "السعر: من الأقل للأعلى"];
const priceOptions = ["أقل من 25", "25–40 ₪", "+40 ₪"];
const ratingOptions = ["+4.5 ★", "+4.0 ★", "الكل"];
const deliveryOptions = ["توصيل مجاني", "عروض وخصومات", "أعمال بيت فقط"];

export function FiltersSheet({ dialog, onClose, onApply }: { dialog: RefObject<HTMLDialogElement | null>; onClose: () => void; onApply: () => void }) {
  const [sort, setSort] = useState(0);
  const [price, setPrice] = useState<number | null>(1);
  const [rating, setRating] = useState(0);
  const [delivery, setDelivery] = useState([true, false, false]);
  const prefix = useId();
  function clear() {
    setSort(0); setPrice(null); setRating(2); setDelivery([false, false, false]);
  }
  return (
    <dialog ref={dialog} aria-labelledby={`${prefix}-heading`} className={styles.dialog} onClose={onClose}>
      <div className={styles.scrim} aria-hidden="true" onClick={() => dialog.current?.close()} />
      <div className={styles.sheet}>
        <div className={styles.handle} aria-hidden="true" />
        <header className={styles.heading}><h2 id={`${prefix}-heading`}>الفلترة والترتيب</h2><button type="button" onClick={clear}>مسح الكل</button></header>
        <fieldset className={styles.sort}>
          <legend>ترتيب حسب</legend>
          <div>{sortOptions.map((label, i) => <label key={label}>{label}<input type="radio" name={`${prefix}-sort`} checked={i === sort} onChange={() => setSort(i)} /></label>)}</div>
        </fieldset>
        <hr className={styles.separator} />
        <section className={styles.price} aria-labelledby={`${prefix}-price`}>
          <h3 id={`${prefix}-price`}>نطاق السعر</h3><div className={styles.chips}>{priceOptions.map((label, i) => <button key={label} type="button" aria-pressed={price === i} onClick={() => setPrice(i)}><bdi>{label}</bdi></button>)}</div>
        </section>
        <section className={styles.rating} aria-labelledby={`${prefix}-rating`}>
          <h3 id={`${prefix}-rating`}>التقييم</h3><div className={styles.chips}>{ratingOptions.map((label, i) => <button key={label} type="button" aria-pressed={rating === i} onClick={() => setRating(i)}><bdi>{label}</bdi></button>)}</div>
        </section>
        <div className={styles.switches}>
          {deliveryOptions.map((label, i) => <label key={label}>{label}<input type="checkbox" role="switch" checked={delivery[i]} onChange={(event) => setDelivery((items) => items.map((item, j) => i === j ? event.target.checked : item))} /></label>)}
        </div>
        <button className={styles.apply} type="button" onClick={onApply} aria-describedby={`${prefix}-demo`}>عرض 12 نتيجة</button>
        <span id={`${prefix}-demo`} className="sr-only">إعدادات تجريبية محلية. لا تتغير نتائج لوحة التصميم.</span>
      </div>
    </dialog>
  );
}

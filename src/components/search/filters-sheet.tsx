"use client";

import { useId, type RefObject } from "react";
import { defaultPizzaFilters, pizzaPrices, pizzaRatings, pizzaSorts, type PizzaFilters } from "@/lib/demo-pizza-filters";
import styles from "./filters.module.css";

const labels = {
  ar: {
    sort: { default: "ترتيب القائمة", rating: "الأعلى تقييمًا", delivery: "الأسرع توصيلًا", price: "السعر: من الأقل للأعلى" },
    price: { under25: "أقل من 25 ₪", "25to40": "25–40 ₪", over40: "أكثر من 40 ₪" },
    rating: { all: "أي تقييم", "4.8": "4.8+ ★", "4.9": "4.9+ ★" },
  },
  en: {
    sort: { default: "Menu order", rating: "Top rated", delivery: "Fastest delivery", price: "Price: low to high" },
    price: { under25: "Under ₪25", "25to40": "₪25–40", over40: "Over ₪40" },
    rating: { all: "Any rating", "4.8": "4.8+ ★", "4.9": "4.9+ ★" },
  },
} as const;

export function pizzaSortLabel(locale: "ar" | "en", sort: PizzaFilters["sort"]) {
  return labels[locale].sort[sort];
}

type Props = {
  locale: "ar" | "en";
  theme: "light" | "dark";
  dialog: RefObject<HTMLDialogElement | null>;
  draft: PizzaFilters;
  count: number;
  onChange: (filters: PizzaFilters) => void;
  onApply: () => void;
};

export function FiltersSheet({ dialog, draft, count, onChange, onApply, locale, theme }: Props) {
  const en = locale === "en";
  const text = labels[locale];
  const prefix = useId();
  return (
    <dialog ref={dialog} aria-labelledby={`${prefix}-heading`} className={styles.dialog} lang={locale} data-theme={theme}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className={styles.sheet}>
        <div className={styles.handle} aria-hidden="true" />
        <header className={styles.heading}>
          <h2 id={`${prefix}-heading`}>{en ? "Filter & sort" : "الفلترة والترتيب"}</h2>
          <button type="button" className={styles.close} onClick={() => dialog.current?.close()} aria-label={en ? "Close filters" : "إغلاق الفلاتر"}>×</button>
        </header>
        <fieldset className={styles.sort}>
          <legend>{en ? "Sort by" : "ترتيب حسب"}</legend>
          <div>{pizzaSorts.map((sort) => <label key={sort}>{text.sort[sort]}<input type="radio" name={`${prefix}-sort`} checked={draft.sort === sort} onChange={() => onChange({ ...draft, sort })} /></label>)}</div>
        </fieldset>
        <hr className={styles.separator} />
        <section className={styles.price} aria-labelledby={`${prefix}-price`}>
          <h3 id={`${prefix}-price`}>{en ? "Price range" : "نطاق السعر"}</h3><div className={styles.chips}>{pizzaPrices.map((price) => <button key={price} type="button" aria-pressed={draft.price === price} onClick={() => onChange({ ...draft, price: draft.price === price ? null : price })}><bdi>{text.price[price]}</bdi></button>)}</div>
        </section>
        <section className={styles.rating} aria-labelledby={`${prefix}-rating`}>
          <h3 id={`${prefix}-rating`}>{en ? "Rating" : "التقييم"}</h3><div className={styles.chips}>{pizzaRatings.map((rating) => <button key={rating} type="button" aria-pressed={draft.rating === rating} onClick={() => onChange({ ...draft, rating })}><bdi>{text.rating[rating]}</bdi></button>)}</div>
        </section>
        <footer className={styles.actions}>
          <button className={styles.clear} type="button" onClick={() => onChange(defaultPizzaFilters)}>{en ? "Clear all" : "مسح الكل"}</button>
          <button className={styles.apply} type="button" onClick={onApply} aria-live="polite">{en ? `Show ${count} ${count === 1 ? "result" : "results"}` : `عرض النتائج (${count})`}</button>
        </footer>
      </div>
    </dialog>
  );
}

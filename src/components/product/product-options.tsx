import Image from "next/image";
import { ProductGlyph, type ProductGlyphName } from "./product-glyph";
import styles from "./product.module.css";

export const productSizes = [
  { id: "small", label: "صغير", caption: "24 سم" }, { id: "medium", label: "وسط", caption: "30 سم" }, { id: "large", label: "كبير", caption: "36 سم" },
] as const;
export const productDoughs = [
  { id: "crispy", label: "مقرمشة" }, { id: "classic", label: "تقليدية" }, { id: "thin", label: "رقيقة" },
] as const;
export const productExtras = [
  { id: "cheese", label: "جبنة إضافية", price: 4 }, { id: "pepperoni", label: "بيبروني", price: 5 },
  { id: "mushroom", label: "فطر", price: 3 }, { id: "olive", label: "زيتون", price: 2 },
] as const;
export type ExtraId = (typeof productExtras)[number]["id"];

type Choice = { id: ProductGlyphName; label: string; caption?: string };

export function ProductChoices<T extends Choice>({ label, options, active, onPick, size }: {
  label: string; options: readonly T[]; active: T["id"]; onPick: (id: T["id"]) => void; size?: boolean;
}) {
  return (
    <section className={styles.grouped} aria-label={label}>
      <h2>{label}{size && <span className={styles.required} aria-hidden="true"> *</span>}</h2>
      <div className={styles.options} data-size={Boolean(size)}>
        {options.map((option) => (
          <button key={option.id} className={styles.option} type="button" aria-pressed={active === option.id} onClick={() => onPick(option.id)}>
            <ProductGlyph name={option.id} />
            <span><strong>{option.label}</strong>{option.caption && <small>{option.caption}</small>}</span>
            {active === option.id && <span className={styles.check}><ProductGlyph name="check" /></span>}
          </button>
        ))}
      </div>
    </section>
  );
}

export function ProductExtras({ selected, onToggle }: { selected: readonly ExtraId[]; onToggle: (id: ExtraId) => void }) {
  return (
    <section className={styles.grouped} aria-label="إضافات">
      <h2>إضافات <small>(اختياري)</small></h2>
      <ul className={styles.extras}>
        {productExtras.map((extra) => (
          <li key={extra.id} className={styles.extra}>
            <span className={styles.extraImage}><Image src={`/bloombite/product/${extra.id}.jpg`} alt="" fill sizes="64px" /></span>
            <strong>{extra.label}</strong>
            <span dir="ltr">+ {extra.price.toFixed(2)} ₪</span>
            <button type="button" aria-label={extra.label} aria-pressed={selected.includes(extra.id)} onClick={() => onToggle(extra.id)}>
              <ProductGlyph name={selected.includes(extra.id) ? "check" : "extra"} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

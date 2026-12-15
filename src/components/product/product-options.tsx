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
export const englishSizes = [
  { id: "small", label: "Small", caption: "24 cm" }, { id: "medium", label: "Medium", caption: "30 cm" }, { id: "large", label: "Large", caption: "36 cm" },
] as const;
export const englishDoughs = [
  { id: "crispy", label: "Crispy" }, { id: "classic", label: "Classic" }, { id: "thin", label: "Thin" },
] as const;
export const englishExtras = [
  { ...productExtras[0], label: "Extra cheese" }, { ...productExtras[1], label: "Pepperoni" },
  { ...productExtras[2], label: "Mushroom" }, { ...productExtras[3], label: "Olives" },
] as const;
export type ExtraId = (typeof productExtras)[number]["id"];

type Choice<Id extends ProductGlyphName> = { id: Id; label: string; caption?: string };

export function ProductChoices<Id extends ProductGlyphName>({ label, options, active, onPick, size, dark = false, locale = "ar" }: {
  locale?: "ar" | "en";
  dark?: boolean;
  label: string; options: readonly Choice<Id>[]; active: Id; onPick: (id: Id) => void; size?: boolean;
}) {
  return (
    <section className={styles.grouped} aria-label={label}>
      <h2>{label}{size && <span className={styles.required} aria-hidden="true"> *</span>}</h2>
      <div className={styles.options} data-size={Boolean(size)}>
        {options.map((option) => (
          <button key={option.id} className={styles.option} type="button" aria-pressed={active === option.id} onClick={() => onPick(option.id)}>
            <ProductGlyph dark={dark} locale={locale} name={option.id} />
            <span><strong>{option.label}</strong>{option.caption && <small>{option.caption}</small>}</span>
            {active === option.id && <span className={styles.check}><ProductGlyph dark={dark} locale={locale} name="check" /></span>}
          </button>
        ))}
      </div>
    </section>
  );
}

export function ProductExtras({ selected, onToggle, locale = "ar", dark = false }: { dark?: boolean; locale?: "ar" | "en"; selected: readonly ExtraId[]; onToggle: (id: ExtraId) => void }) {
  const en = locale === "en";
  const label = en ? "Add-ons" : "إضافات";
  return (
    <section className={styles.grouped} aria-label={label}>
      <h2>{label} <small>{en ? "(optional)" : "(اختياري)"}</small></h2>
      <ul className={styles.extras}>
        {(en ? englishExtras : productExtras).map((extra) => (
          <li key={extra.id} className={styles.extra}>
            <span className={styles.extraImage}><Image src={`/bloombite/product/${extra.id}.jpg`} alt="" fill sizes="64px" /></span>
            <strong>{extra.label}</strong>
            <span dir="ltr">{en ? `+ ₪${extra.price.toFixed(2)}` : `+ ${extra.price.toFixed(2)} ₪`}</span>
            <button type="button" aria-label={extra.label} aria-pressed={selected.includes(extra.id)} onClick={() => onToggle(extra.id)}>
              <ProductGlyph dark={dark} locale={locale} name={selected.includes(extra.id) ? "check" : "extra"} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

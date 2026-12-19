"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Product } from "@/lib/catalog";
import { addGuestLine, configuredLine, useGuestCart } from "@/lib/live-cart";
import { Availability, CatalogImage } from "./catalog-menu";
import styles from "./catalog-menu.module.css";

type Props = {
  product: Product;
  lang: "ar" | "en";
  root: string;
  slug: string;
  back: string;
  alternate: string;
  restaurant: string;
};

function minorUnits(value: string) {
  return Number(value.replace(".", ""));
}

type ChoiceProps = {
  group: Product["groups"][number];
  lang: Props["lang"];
  currency: string;
  selected: string[];
  onChange: (selection: string[]) => void;
};

function Choices({ group, lang, currency, selected, onChange }: ChoiceProps) {
  const en = lang === "en";
  const single = group.min === 1 && group.max === 1;
  const remaining = group.min - selected.length;
  const limit = !single && selected.length >= group.max;
  const bounds = group.min === group.max ? group.max : `${group.min}–${group.max}`;
  return (
    <fieldset className={styles.options} aria-describedby={group.id}>
      <legend>{group.name[lang]}</legend>
      <p id={group.id} aria-live="polite">
        {remaining > 0 ? (en ? `Choose ${remaining} more` : `اختر ${remaining} إضافي`) :
          limit ? (en ? "Selection limit reached" : "بلغت الحد الأقصى للاختيارات") :
            (en ? `Choose ${bounds}` : `اختر ${bounds}`)}
      </p>
      {group.choices.map(choice => {
        const checked = selected.includes(choice.id);
        return (
          <label key={choice.id}>
            <input type={single ? "radio" : "checkbox"} name={group.id} checked={checked}
              disabled={!choice.available || (limit && !checked)}
              onChange={() => onChange(single ? [choice.id] : checked
                ? selected.filter(id => id !== choice.id) : [...selected, choice.id])} />
            <span>{choice.name[lang]}</span>
            {!choice.available ? <span>{en ? "Unavailable" : "غير متاح"}</span> :
              choice.delta !== "0.00" && <bdi dir="ltr">+{choice.delta} {currency}</bdi>}
          </label>
        );
      })}
    </fieldset>
  );
}

export function CatalogProduct({ product, lang, root, slug, back, alternate, restaurant }: Props) {
  const router = useRouter();
  const cart = useGuestCart();
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const en = lang === "en";
  const { amount, currency } = product.price;
  let unitPrice = minorUnits(amount);
  for (const group of product.groups) {
    for (const choice of group.choices) {
      if (selected[group.id]?.includes(choice.id)) unitPrice += minorUnits(choice.delta);
    }
  }
  const cents = unitPrice * quantity;
  const total = Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
  const { open, paused, in_stock } = product.availability;
  const ready = open && !paused && in_stock && product.groups.every(g => (selected[g.id]?.length ?? 0) >= g.min);

  async function add() {
    setSaving(true);
    setError(null);
    try {
      const line = configuredLine(product, slug, selected, quantity, total);
      await addGuestLine(cart, line);
      router.push(root + "/cart");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(
        message === "incompatible"
          ? (en ? "Your cart has items from another restaurant. Try again after clearing or switching." : "تحتوي سلتك على أصناف من مطعم آخر. حاول مرة أخرى بعد التفريغ أو التبديل.")
          : (en ? "Could not validate your selection. Try again." : "تعذر التحقق من اختياراتك. حاول مرة أخرى."),
      );
    } finally {
      setSaving(false);
    }
  }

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
          {product.groups.map(group => (
            <Choices key={group.id} group={group} lang={lang} currency={currency}
              selected={selected[group.id] ?? []}
              onChange={ids => setSelected({ ...selected, [group.id]: ids })} />
          ))}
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
          <button className={styles.buy} type="button" disabled={!ready || saving} onClick={add}>
            {en ? "Add to cart" : "أضف إلى السلة"}
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </main>
  );
}

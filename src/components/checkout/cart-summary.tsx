import { CartGlyph } from "./cart-glyph";
import styles from "./cart.module.css";

export function Amount({ amount, discount = false }: { amount: number; discount?: boolean }) {
  return <bdi dir="ltr" className={styles.amount}><small>₪</small><strong>{amount.toFixed(2)}{discount && "-"}</strong></bdi>;
}

const labels = {
  ar: { label: "ملخص الطلب", subtotal: "مجموع الطلبات", fee: "رسوم التوصيل", discount: "خصم تجريبي", total: "الإجمالي", tax: "شامل ضريبة القيمة المضافة" },
  en: { label: "Order summary", subtotal: "Subtotal", fee: "Delivery fee", discount: "Demo discount", total: "Total", tax: "VAT included" },
} as const;

export function CartSummary({ subtotal, fee, discount, total, arDark, locale = "ar" }: { subtotal: number; fee: number; discount: number; total: number; arDark?: boolean; locale?: "ar" | "en" }) {
  const text = labels[locale];
  return (
    <section className={styles.summary} aria-label={text.label}>
      <h2><CartGlyph arDark={arDark} name="summary" />{text.label}</h2>
      <div className={styles.summaryLine}><span>{text.subtotal}</span><Amount amount={subtotal} /></div>
      <div className={styles.summaryLine}><span>{text.fee}<CartGlyph arDark={arDark} name="info" /></span><Amount amount={fee} /></div>
      <div className={`${styles.summaryLine} ${styles.discount}`}><span>{text.discount}</span><Amount amount={discount} discount /></div>
      <hr />
      <div className={styles.total}><span><strong>{text.total}</strong><small>{text.tax}</small></span><Amount amount={total} /></div>
    </section>
  );
}

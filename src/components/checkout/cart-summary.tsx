import { CartGlyph } from "./cart-glyph";
import styles from "./cart.module.css";

export function Amount({ amount, discount = false }: { amount: number; discount?: boolean }) {
  return <bdi dir="ltr" className={styles.amount}><small>₪</small><strong>{amount.toFixed(2)}{discount && "-"}</strong></bdi>;
}

export function CartSummary({ subtotal, fee, discount, total }: { subtotal: number; fee: number; discount: number; total: number }) {
  return (
    <section className={styles.summary} aria-label="ملخص الطلب">
      <h2><CartGlyph name="summary" />ملخص الطلب</h2>
      <div className={styles.summaryLine}><span>مجموع الطلبات</span><Amount amount={subtotal} /></div>
      <div className={styles.summaryLine}><span>رسوم التوصيل<CartGlyph name="info" /></span><Amount amount={fee} /></div>
      <div className={`${styles.summaryLine} ${styles.discount}`}><span>الخصم</span><Amount amount={discount} discount /></div>
      <hr />
      <div className={styles.total}><span><strong>الإجمالي</strong><small>شامل ضريبة القيمة المضافة</small></span><Amount amount={total} /></div>
    </section>
  );
}

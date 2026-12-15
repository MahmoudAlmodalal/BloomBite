"use client";

import Link from "next/link";
import { useState } from "react";
import { cartTotals, useDemoCart } from "@/lib/demo-cart";
import { CartGlyph } from "./cart-glyph";
import { CartSummary } from "./cart-summary";
import { CheckoutGlyph } from "./checkout-glyph";
import { CheckoutShell } from "./checkout-shell";
import cart from "./cart.module.css";
import styles from "./checkout.module.css";

const methods = [
  { id: "card", label: "البطاقة البنكية" }, { id: "apple", label: "Apple Pay" }, { id: "cash", label: "الدفع عند الاستلام" },
] as const;
type Method = (typeof methods)[number]["id"];

function PaymentMarks({ method }: { method: Method }) {
  if (method === "cash") return <CheckoutGlyph name="cash" />;
  if (method === "apple") return <span className={styles.apple} aria-hidden="true">Pay</span>;
  return <span className={styles.cardMarks} aria-hidden="true" dir="ltr">VISA<span><i /><i /></span></span>;
}

export function CheckoutScreen({ confirmedHref, failedHref }: { confirmedHref?: string; failedHref?: string }) {
  const items = useDemoCart();
  const [method, setMethod] = useState<Method>("card");
  const action = <>تأكيد الطلب<CheckoutGlyph name="shield" /></>;
  return (
    <CheckoutShell title="الدفع" step={2} backHref="/cart" action={confirmedHref && items.length ? <Link className={cart.primary} href={confirmedHref} aria-describedby="demo-checkout-note">{action}</Link> : <button className={cart.primary} type="button" disabled>{action}</button>}>
      <p id="demo-checkout-note" className="sr-only">هذه تجربة محلية. لن تُرسل أي طلبات ولن يتم الدفع فعليًا. خيار Apple Pay يعرض شاشة فشل تجريبية فقط.</p>
      <section className={styles.address} aria-labelledby="delivery-address">
        <h2 id="delivery-address"><CheckoutGlyph name="pin" />عنوان التوصيل</h2>
        <button className={styles.addressRow} type="button" disabled><CheckoutGlyph name="address" /><span>البيت - حي الرمال، شارع الشهداء</span><CartGlyph name="chevron" /></button>
      </section>
      <section className={styles.time} aria-labelledby="delivery-time">
        <h2 id="delivery-time"><CheckoutGlyph name="clock" />وقت التوصيل</h2>
        <div className={styles.times}>
          <div className={styles.fast}><span className={styles.check}><CheckoutGlyph name="check" /></span><span><strong>أسرع وقت</strong><small>25 - 35 دقيقة</small></span></div>
          <button type="button" disabled><CheckoutGlyph name="calendar" /><span><strong>تحديد وقت</strong><small>اختر موعدًا مناسبًا</small></span></button>
        </div>
      </section>
      <fieldset className={styles.payment} aria-describedby="demo-checkout-note">
        <legend><CheckoutGlyph name="card" />طريقة الدفع</legend>
        <div>
          {methods.map(({ id, label }) => id === "apple" && failedHref ?
            <Link key={id} className={styles.method} data-method={id} data-checked={false} href={failedHref} aria-describedby="demo-checkout-note">
              <span className={styles.unselected} aria-hidden="true" /><strong>{label}</strong><PaymentMarks method={id} />
            </Link> : <label key={id} className={styles.method} data-method={id} data-checked={method === id}>
            <input type="radio" name="demo-payment" value={id} checked={method === id} onChange={() => setMethod(id)} />
            <strong>{label}</strong><PaymentMarks method={id} />
          </label>)}
        </div>
      </fieldset>
      <CartSummary {...cartTotals(items)} />
    </CheckoutShell>
  );
}

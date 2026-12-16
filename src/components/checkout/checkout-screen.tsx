"use client";

import Link from "next/link";
import { useState } from "react";
import { cartTotals, useDemoCart } from "@/lib/demo-cart";
import { CartGlyph } from "./cart-glyph";
import { CartSummary } from "./cart-summary";
import { CheckoutDarkArGlyph } from "./checkout-dark-ar-glyph";
import { CheckoutGlyph } from "./checkout-glyph";
import { CheckoutShell } from "./checkout-shell";
import cart from "./cart.module.css";
import styles from "./checkout.module.css";

const methods = {
  ar: [{ id: "card", label: "البطاقة البنكية" }, { id: "apple", label: "Apple Pay" }, { id: "cash", label: "الدفع عند الاستلام" }],
  en: [{ id: "card", label: "Bank card" }, { id: "apple", label: "Apple Pay" }, { id: "cash", label: "Cash on delivery" }],
} as const;
type Method = (typeof methods)["ar"][number]["id"];

function PaymentMarks({ method, arDark }: { method: Method; arDark?: boolean }) {
  if (method === "cash") return <CheckoutGlyph arDark={arDark} name="cash" />;
  if (method === "apple") return <span className={styles.apple} aria-hidden="true">Pay</span>;
  return <span className={styles.cardMarks} aria-hidden="true" dir="ltr">VISA<span><i /><i /></span></span>;
}

export function CheckoutScreen({ confirmedHref, failedHref, locale = "ar", theme = "light" }: { theme?: "light" | "dark"; confirmedHref?: string; failedHref?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const items = useDemoCart(dark ? (en ? "en-dark" : "ar-dark") : "default");
  const [method, setMethod] = useState<Method>("card");
  const action = <>{en ? "Confirm order" : "تأكيد الطلب"}<CheckoutGlyph arDark={arDark} name="shield" /></>;
  return (
    <CheckoutShell title={en ? "Payment" : "الدفع"} step={2} backHref={en ? (dark ? "/en/dark/cart" : "/en/cart") : arDark ? "/ar/dark/cart" : "/cart"} lang={locale} theme={theme} summary={<CartSummary arDark={arDark} locale={locale} {...cartTotals(items)} />} action={confirmedHref && items.length ? <Link className={cart.primary} href={confirmedHref} aria-describedby="demo-checkout-note">{action}</Link> : <button className={cart.primary} type="button" disabled>{action}</button>}>
      <p id="demo-checkout-note" className="sr-only">{en ? "This is a local demo. No order is submitted and no payment is made. Apple Pay only shows the demo failure screen." : "هذه تجربة محلية. لن تُرسل أي طلبات ولن يتم الدفع فعليًا. خيار Apple Pay يعرض شاشة فشل تجريبية فقط."}</p>
      <section className={styles.address} aria-labelledby="delivery-address">
        <h2 id="delivery-address"><CheckoutGlyph arDark={arDark} name="pin" />{en ? "Delivery address" : "عنوان التوصيل"}</h2>
        <button className={styles.addressRow} type="button" disabled><CheckoutGlyph arDark={arDark} name="address" /><span>{en ? "Home - Al Rimal, Al Shuhada St." : "البيت - حي الرمال، شارع الشهداء"}</span>{arDark ? <CheckoutDarkArGlyph name="addressChevron" /> : <CartGlyph name="chevron" />}</button>
      </section>
      <section className={styles.time} aria-labelledby="delivery-time">
        <h2 id="delivery-time"><CheckoutGlyph arDark={arDark} name="clock" />{en ? "Delivery time" : "وقت التوصيل"}</h2>
        <div className={styles.times}>
          <div className={styles.fast}><span className={styles.check}><CheckoutGlyph arDark={arDark} name="check" /></span><span><strong>{en ? "ASAP" : "أسرع وقت"}</strong><small>{en ? "25 - 35 min" : "25 - 35 دقيقة"}</small></span></div>
          <button type="button" disabled><CheckoutGlyph arDark={arDark} name="calendar" /><span><strong>{en ? "Schedule" : "تحديد وقت"}</strong><small>{en ? "Pick a convenient time" : "اختر موعدًا مناسبًا"}</small></span></button>
        </div>
      </section>
      <fieldset className={styles.payment} aria-describedby="demo-checkout-note">
        <legend><CheckoutGlyph arDark={arDark} name="card" />{en ? "Payment method" : "طريقة الدفع"}</legend>
        <div>
          {methods[locale].map(({ id, label }) => id === "apple" && failedHref ?
            <Link key={id} className={styles.method} data-method={id} data-checked={false} href={failedHref} aria-describedby="demo-checkout-note">
              <span className={styles.unselected} aria-hidden="true" /><strong>{label}</strong><PaymentMarks arDark={arDark} method={id} />
            </Link> : <label key={id} className={styles.method} data-method={id} data-checked={method === id}>
            <input type="radio" name="demo-payment" value={id} disabled={dark && id === "apple"} checked={method === id} onChange={() => setMethod(id)} />
            <strong>{label}</strong><PaymentMarks arDark={arDark} method={id} />
          </label>)}
        </div>
      </fieldset>
      <aside className={cart.desktopNote}>
        <div><strong>{en ? "Demo checkout" : "دفع تجريبي"}</strong><p>{en ? "No order is sent and no payment is made in this preview." : "ما رح ينرسل طلب أو ينسحب مبلغ في هالمعاينة."}</p></div>
      </aside>
    </CheckoutShell>
  );
}

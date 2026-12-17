"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { demoAddresses } from "@/lib/demo-addresses";
import { cartTotals, demoCartScope, useDemoCart } from "@/lib/demo-cart";
import { recordDemoReceipt } from "@/lib/demo-checkout-receipt";
import { CartGlyph } from "./cart-glyph";
import { CartSummary } from "./cart-summary";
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
  const items = useDemoCart(demoCartScope(locale, theme));
  const router = useRouter();
  const [method, setMethod] = useState<Method>("card");
  const paymentHeading = useRef<HTMLLegendElement>(null);
  const hasItems = items.length > 0;
  useEffect(() => {
    const target = paymentHeading.current;
    if (target && window.location.hash === "#payment-method") {
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    }
  }, [hasItems]);

  const cartHref = en ? (dark ? "/en/dark/cart" : "/en/cart") : arDark ? "/ar/dark/cart" : "/cart";
  const shell = { title: en ? "Payment" : "الدفع", step: 2, backHref: cartHref, lang: locale, theme } as const;
  if (!hasItems) {
    return <CheckoutShell {...shell}>
      <section className={styles.empty} aria-labelledby="empty-checkout-title">
        <h2 id="empty-checkout-title">{en ? "Your cart is empty" : "سلتك فارغة"}</h2>
        <p>{en ? "Add something to your cart before checking out." : "أضف وجبة إلى سلتك قبل متابعة الدفع."}</p>
        <Link className={cart.primary} href={cartHref}>{en ? "Back to cart" : "العودة إلى السلة"}</Link>
      </section>
    </CheckoutShell>;
  }
  const [home, address] = demoAddresses[locale][0];
  const apple = method === "apple";
  const totals = cartTotals(items);
  function finishDemo() {
    if (!confirmedHref) return;
    const id = recordDemoReceipt(`${locale}-${theme}`, {
      count: items.reduce((sum, item) => sum + item.quantity, 0),
      total: totals.total,
    });
    router.push(`${confirmedHref}?${new URLSearchParams({ demo: id })}`);
  }
  const action = apple ? failedHref && <Link className={cart.primary} href={failedHref} aria-describedby="demo-checkout-note">
    {en ? "Simulate payment failure" : "محاكاة تعذّر الدفع"}<CheckoutGlyph arDark={arDark} name="shield" />
  </Link> : confirmedHref && <button type="button" className={cart.primary} onClick={finishDemo} aria-describedby="demo-checkout-note">
    {en ? "Finish demo checkout" : "إنهاء الدفع التجريبي"}<CheckoutGlyph arDark={arDark} name="shield" />
  </button>;
  return (
    <CheckoutShell {...shell} summary={<CartSummary arDark={arDark} locale={locale} {...totals} />} action={action}>
      <aside className={styles.demo} id="demo-checkout-note">
        <CartGlyph arDark={arDark} name="info" />
        <p><strong>{en ? "Demo checkout" : "دفع تجريبي"}</strong><span>{en ? "No real order or payment." : "ما رح ينرسل طلب أو ينسحب مبلغ."}</span></p>
      </aside>
      <section className={styles.address} aria-labelledby="delivery-address">
        <h2 id="delivery-address"><CheckoutGlyph arDark={arDark} name="pin" />{en ? "Delivery address" : "عنوان التوصيل"}</h2>
        <div className={styles.detail}><CheckoutGlyph arDark={arDark} name="address" /><div><strong>{home} · {address}</strong><small>{en ? "Sample address · can’t be changed" : "عنوان تجريبي غير قابل للتعديل"}</small></div></div>
      </section>
      <section className={styles.time} aria-labelledby="delivery-time">
        <h2 id="delivery-time"><CheckoutGlyph arDark={arDark} name="clock" />{en ? "Delivery time" : "وقت التوصيل"}</h2>
        <div className={styles.detail}><span className={styles.check}><CheckoutGlyph arDark={arDark} name="check" /></span><div><strong>{en ? "As soon as possible" : "بأسرع وقت"}</strong><small>{en ? "25 to 35 min · sample estimate" : "من 25 إلى 35 دقيقة · تقدير تجريبي"}</small></div></div>
      </section>
      <fieldset className={styles.payment}>
        <legend ref={paymentHeading} id="payment-method" tabIndex={-1}><CheckoutGlyph arDark={arDark} name="card" />{en ? "Payment method" : "طريقة الدفع"}</legend>
        <div>
          {methods[locale].filter(({ id }) => id !== "apple" || failedHref).map(({ id, label }) => (
            <label key={id} className={styles.method} data-method={id} data-checked={method === id}>
              <input type="radio" name="demo-payment" value={id} checked={method === id} onChange={() => setMethod(id)} aria-labelledby={`payment-label-${id}`} aria-describedby={id === "apple" ? "apple-pay-note" : undefined} />
              <span className={styles.methodCopy}><strong id={`payment-label-${id}`} lang={id === "apple" ? "en" : undefined}>{label}</strong>
                {id === "apple" && <small id="apple-pay-note">{en ? "Try the failure screen" : "جرّب شاشة تعذّر الدفع"}</small>}
              </span>
              <PaymentMarks arDark={arDark} method={id} />
            </label>
          ))}
        </div>
      </fieldset>
    </CheckoutShell>
  );
}

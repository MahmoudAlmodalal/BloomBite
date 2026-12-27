"use client";

import Link from "next/link";
import { redirect, useSearchParams } from "next/navigation";
import { appRoot } from "@/components/identity/api";
import { qaPreviews } from "@/lib/qa-preview";
import { Suspense, useSyncExternalStore } from "react";
import { findDemoReceipt, readDemoReceiptSnapshot } from "@/lib/demo-checkout-receipt";
import { CONFETTI, DARK_CONFETTI, DARK_AR_CONFETTI } from "./confirmation-confetti";
import { ConfirmationGlyph } from "./confirmation-glyph";
import { LiveConfirmation } from "./live-confirmation";
import cart from "./cart.module.css";
import styles from "./confirmation.module.css";

type Props = { theme?: "light" | "dark"; locale?: "ar" | "en" };
const subscribe = () => () => {};
const serverSnapshot = () => "";

function ConfirmationContent({ locale = "ar", theme = "light", id }: Props & { id?: string | null }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const root = en ? (dark ? "/en/dark" : "/en") : arDark ? "/ar/dark" : "";
  const snapshot = useSyncExternalStore(subscribe, () => readDemoReceiptSnapshot(`${locale}-${theme}`), serverSnapshot);
  const receipt = id ? findDemoReceipt(snapshot, id) : undefined;
  const title = receipt ? (en ? "Demo checkout complete" : "اكتمل الدفع التجريبي") : (en ? "Demo checkout preview" : "معاينة الدفع التجريبي");
  return (
    <main className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme} aria-describedby="demo-confirmation">
      <div className={styles.frame}>
        <Link className={styles.close} href={root || "/"} aria-label={en ? "Close" : "إغلاق"}><ConfirmationGlyph arDark={arDark} dark={dark} name="close" /></Link>
        <div className={styles.illustration} aria-hidden="true" data-complete={Boolean(receipt)}>
          {receipt && <svg className={styles.confetti} width="390" height="310" viewBox="0 0 390 310" preserveAspectRatio="none">
            {(arDark ? DARK_AR_CONFETTI : dark ? DARK_CONFETTI : CONFETTI).map(([x,y,w,h,a,b,c,d,opacity,color], index) => <rect key={index} width={w} height={h} rx={Math.min(w,h)/2} transform={`matrix(${a} ${b} ${c} ${d} ${x} ${y})`} fill={color} opacity={opacity} />)}
          </svg>}
          <span className={styles.ring}><ConfirmationGlyph arDark={arDark} dark={dark} name={receipt ? "success" : "note"} /></span>
        </div>
        <header className={styles.message}>
          <span className={styles.badge}>{en ? "DEMO" : "تجريبي"}</span>
          <h1>{title}</h1>
          <p id="demo-confirmation">{en ? "No order was sent and no payment was taken." : "لم يُرسل أي طلب ولم يُخصم أي مبلغ."}</p>
        </header>
        {receipt ? <section className={styles.summary} aria-labelledby="receipt-title">
          <h2 id="receipt-title">{en ? "Demo summary" : "الملخص التجريبي"}</h2>
          <dl>
            <div><dt>{en ? "Items" : "عدد الأصناف"}</dt><dd><bdi>{receipt.count}</bdi></dd></div>
            <div><dt>{en ? "Demo total" : "المجموع التجريبي"}</dt><dd><bdi dir="ltr">₪{receipt.total.toFixed(2)}</bdi></dd></div>
          </dl>
        </section> : <p className={styles.preview}>{en ? "Finish a demo checkout in this tab to see its summary." : "أكمل الدفع التجريبي في علامة التبويب هذه لعرض الملخص."}</p>}
        <div className={styles.actions}>
          <Link className={cart.primary} href={receipt ? (root || "/") : `${root}/cart`}>{receipt ? (en ? "Back to home" : "العودة إلى الرئيسية") : (en ? "View demo cart" : "عرض السلة التجريبية")}</Link>
          {receipt && <Link className={styles.secondary} href={`${root}/cart`}>{en ? "Back to cart" : "العودة إلى السلة"}</Link>}
        </div>
      </div>
    </main>
  );
}

function ConfirmationFromUrl(props: Props) {
  const params = useSearchParams();
  const orderId = params.get("order");
  if (orderId) {
    return <LiveConfirmation orderId={orderId} locale={props.locale} theme={props.theme} />;
  }
  if (!qaPreviews) redirect(appRoot(props.locale ?? "ar", props.theme ?? "light") + "/orders");
  return <ConfirmationContent {...props} id={params.get("demo")} />;
}

export function ConfirmationScreen(props: Props) {
  return <Suspense fallback={null}><ConfirmationFromUrl {...props} /></Suspense>;
}

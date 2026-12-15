import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { CartGlyph } from "./cart-glyph";
import { CheckoutGlyph } from "./checkout-glyph";
import styles from "./cart.module.css";

const steps = ["السلة", "الدفع", "تأكيد الطلب"];

export function CheckoutStepper({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className={styles.stepper} data-step={step} aria-label="مراحل الطلب">
      {steps.map((label, index) => (
        <li key={label} data-complete={index + 1 <= step} aria-current={index + 1 === step ? "step" : undefined}>
          <span>{index + 1 < step ? <CheckoutGlyph name="stepCheck" /> : index + 1}</span><strong>{label}</strong>
        </li>
      ))}
    </ol>
  );
}

export function CheckoutShell({ title, step, backHref, children, action }: {
  title: string; step: 1 | 2 | 3; backHref: string; children: ReactNode; action?: ReactNode;
}) {
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>{title}</h1>
        <Link className={styles.back} href={backHref} aria-label="رجوع"><CartGlyph name="back" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <CheckoutStepper step={step} />
        <div className={styles.content}>{children}</div>
      </main>
      {action && <footer className={styles.footer}>{action}</footer>}
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { CartGlyph } from "./cart-glyph";
import { CheckoutGlyph } from "./checkout-glyph";
import styles from "./cart.module.css";

const arabicSteps = ["السلة", "الدفع", "نتيجة التجربة"];
const englishSteps = ["Cart", "Payment", "Demo result"];

export function CheckoutStepper({ step, arDark, locale = "ar" }: { step: 1 | 2 | 3; arDark?: boolean; locale?: "ar" | "en" }) {
  const steps = locale === "en" ? englishSteps : arabicSteps;
  return (
    <ol className={styles.stepper} data-step={step} aria-label={locale === "en" ? "Order steps" : "مراحل الطلب"} dir={locale === "en" ? "ltr" : "rtl"}>
      {steps.map((label, index) => (
        <li key={label} data-complete={index + 1 <= step} aria-current={index + 1 === step ? "step" : undefined}>
          <span>{index + 1 < step ? <CheckoutGlyph arDark={arDark} name="stepCheck" /> : index + 1}</span><strong>{label}</strong>
        </li>
      ))}
    </ol>
  );
}

export function CheckoutShell({ title, step, backHref, children, summary, action, lang = "ar", theme = "light" }: {
  title: string; step: 1 | 2 | 3; backHref: string; children: ReactNode; summary?: ReactNode; action?: ReactNode; theme?: "light" | "dark"; lang?: "ar" | "en";
}) {
  const en = lang === "en";
  return (
    <div className={styles.screen} data-step={step} lang={lang} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>{title}</h1>
        <Link className={styles.back} href={backHref} aria-label={en ? "Back" : "رجوع"}><CartGlyph arDark={!en && theme === "dark"} name="back" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <CheckoutStepper arDark={!en && theme === "dark"} step={step} locale={lang} />
        <div className={styles.content} data-has-summary={!!summary || !!action}>
          {children}
          {(summary || action) && <div className={styles.summaryColumn}>
            {summary}
            {action && <footer className={styles.footer}>{action}</footer>}
          </div>}
        </div>
      </main>
    </div>
  );
}

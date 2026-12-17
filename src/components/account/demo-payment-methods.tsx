import Link from "next/link";
import { DemoAccountPage, demoAccountRoot, type AccountLocale, type AccountTheme } from "./demo-account-page";
import styles from "./demo-account-page.module.css";

const cards = [["Visa •••• 4821", "VISA"], ["Mastercard •••• 7710", "MC"]] as const;

export function DemoPaymentMethods({ locale = "en", theme = "dark", back }: { locale?: AccountLocale; theme?: AccountTheme; back?: string } = {}) {
  const ar = locale === "ar";
  const root = demoAccountRoot(locale, theme);
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "طرق الدفع" : "Payment methods"} back={back ?? root} view="demo-payment-methods">
    <div className={styles.notice}><strong>{ar ? "معاينة تجريبية" : "Demo preview"}</strong>{ar ? "هذه أمثلة فقط. لا توجد بطاقات محفوظة أو أموال حقيقية، ولا يمكن إضافة بطاقة أو شحن رصيد هنا." : "These are examples only. There are no saved cards or real funds. You can’t add a card or top up here."}</div>
    <div className={styles.columns}>
      <section className={`${styles.panel} ${styles.wallet}`}>
        <h2>{ar ? "مثال على رصيد المحفظة" : "Example wallet balance"}</h2>
        <bdi className={styles.amount} dir="ltr">₪45.00</bdi>
        <p>{ar ? "رصيد للعرض فقط، غير متاح للصرف." : "For display only. This balance can’t be spent."}</p>
      </section>
      <section className={styles.panel}>
        <h2>{ar ? "بطاقات للعرض" : "Sample cards"}</h2>
        <ul className={styles.rows}>{cards.map(([label, mark]) => <li key={mark}><span className={styles.mark} aria-hidden="true">{mark}</span><strong><bdi dir="ltr">{label}</bdi></strong></li>)}</ul>
        <Link className={styles.action} href={`${root}/payment-methods/add`}>{ar ? "معاينة شاشة البطاقة" : "Preview card screen"}</Link>
      </section>
    </div>
  </DemoAccountPage>;
}

export function DemoCardPreview({ locale = "en", theme = "dark" }: { locale?: AccountLocale; theme?: AccountTheme } = {}) {
  const ar = locale === "ar";
  const root = demoAccountRoot(locale, theme);
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "معاينة البطاقة" : "Card preview"} back={`${root}/payment-methods`} view="demo-card-preview">
    <div className={styles.notice}><strong>{ar ? "معاينة تجريبية" : "Demo preview"}</strong>{ar ? "لا يمكن إدخال بيانات بطاقة أو حفظها هنا." : "You can’t enter or save card information here."}</div>
    <div className={styles.columns}>
      <div className={styles.cardImage}><strong>{ar ? "بطاقة للعرض" : "Sample card"}</strong><bdi dir="ltr">•••• •••• •••• 4821</bdi><bdi dir="ltr">VISA</bdi></div>
    </div>
  </DemoAccountPage>;
}

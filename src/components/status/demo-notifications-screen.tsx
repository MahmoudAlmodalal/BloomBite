"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ResultsGlyph } from "../search/results-glyph";
import { DiscoveryGlyph } from "./discovery-glyph";
import styles from "./demo-notifications.module.css";

const categories = [
  { id: "all", en: "All", ar: "الكل" },
  { id: "orders", en: "Orders", ar: "الطلبات" },
  { id: "offers", en: "Offers", ar: "العروض" },
  { id: "account", en: "Account", ar: "الحساب" },
] as const;

type Category = (typeof categories)[number]["id"];
type Locale = "en" | "ar";

const examples = [
  {
    id: "delivery", category: "orders", icon: "bike", href: "/orders/258741/tracking",
    en: { title: "Delivery status example", body: "See what the delivery stages could look like for sample order #258741.", action: "Tracking preview" },
    ar: { title: "مثال على حالة التوصيل", body: "شاهد كيف تظهر مراحل التوصيل للطلب التجريبي رقم 258741.", action: "معاينة التتبّع" },
  },
  {
    id: "payment", category: "orders", icon: "check",
    en: { title: "Payment notice example", body: "A receipt could appear here after a real payment. This demo did not charge you." },
    ar: { title: "مثال على إشعار الدفع", body: "قد يظهر إيصال هنا بعد الدفع الفعلي. لم يُخصم منك أي مبلغ في هذه النسخة التجريبية." },
  },
  {
    id: "offer", category: "offers", icon: "tag", href: "/categories",
    en: { title: "Offer notice example", body: "This shows where an offer would appear. There is no discount to claim here.", action: "Browse categories" },
    ar: { title: "مثال على إشعار العروض", body: "هنا قد يظهر إشعار بعرض. لا يوجد خصم متاح للاستخدام هنا.", action: "تصفّح الأقسام" },
  },
  {
    id: "account", category: "account", icon: "shield",
    en: { title: "Account alert example", body: "A sign-in alert could appear here. This example is not activity on your account." },
    ar: { title: "مثال على تنبيه الحساب", body: "قد يظهر تنبيه تسجيل الدخول هنا. هذا المثال لا يعكس أي نشاط على حسابك." },
  },
] as const;

function BackLink({ href, locale }: { href: string; locale: Locale }) {
  return <Link href={href} className={styles.back} aria-label={locale === "ar" ? "رجوع" : "Back"}><ResultsGlyph name="back" /></Link>;
}

function BackFromEntry({ root, locale }: { root: string; locale: Locale }) {
  const from = useSearchParams().get("from");
  return <BackLink href={from === "account" || from === "orders" ? `${root}/${from}` : root} locale={locale} />;
}

export function DemoNotificationsScreen({ locale = "en", theme = "light" }: { locale?: Locale; theme?: "light" | "dark" }) {
  const ar = locale === "ar";
  const root = ar ? "/ar/dark" : theme === "dark" ? "/en/dark" : "/en";
  const [active, setActive] = useState<Category>("all");
  const visible = examples.filter(({ category }) => active === "all" || active === category);

  return <main className={styles.screen} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme={theme} data-view="demo-notifications">
    <header className={styles.header}>
      <Suspense fallback={<BackLink href={root} locale={locale} />}><BackFromEntry root={root} locale={locale} /></Suspense>
      <h1>{ar ? "الإشعارات" : "Notifications"}</h1>
    </header>
    <p className={styles.notice}>{ar ? "هذه أمثلة ثابتة وليست إشعارات فعلية أو نشاطًا على حسابك." : "These are static examples, not live notifications or activity on your account."}</p>
    <div className={styles.filters} role="group" aria-label={ar ? "تصفية أمثلة الإشعارات" : "Filter notification examples"}>
      {categories.map(({ id, ...labels }) => <button key={id} type="button" aria-pressed={active === id} onClick={() => setActive(id)}>{labels[locale]}</button>)}
    </div>
    <div className={styles.feed}>
      {visible.map((example) => {
        const { title, body } = example[locale];
        return <article key={example.id} className={styles.card}>
          <span className={styles.icon} data-kind={example.category} aria-hidden="true"><DiscoveryGlyph name={example.icon} /></span>
          <div className={styles.copy}>
            <p className={styles.category}>{categories.find(({ id }) => id === example.category)?.[locale]}</p>
            <h2>{title}</h2>
            <p>{body}</p>
            {"href" in example && <Link className={styles.action} href={`${root}${example.href}`}>{example[locale].action}</Link>}
          </div>
        </article>;
      })}
    </div>
  </main>;
}

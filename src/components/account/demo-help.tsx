import Link from "next/link";
import { Suspense } from "react";
import { DemoAccountBack, DemoAccountPage, demoAccountRoot, type AccountLocale, type AccountTheme } from "./demo-account-page";
import page from "./demo-account-page.module.css";
import styles from "./demo-help.module.css";

type Query = Promise<{ from?: string | string[] }>;
type HelpProps = { locale: AccountLocale; theme: AccountTheme };

export function DemoHelp({ locale, theme, searchParams }: HelpProps & { searchParams: Query }) {
  const ar = locale === "ar";
  const account = demoAccountRoot(locale, theme);
  const root = account.slice(0, -"/account".length);
  const order = `${root}/orders/258741`;
  const faqs = ar ? [
    { question: "هل الطلبات والتتبّع حقيقية؟", answer: "لا. قائمة الطلبات وخريطة التتبّع أمثلة ثابتة. لا يوجد مندوب أو توصيل مباشر.", link: "معاينة التتبّع", href: `${order}/tracking` },
    { question: "كيف أجرّب الدفع؟", answer: "افتح السلة التجريبية وتابع إلى الدفع. يمكنك تجربة الخيارات من دون إدخال بيانات بطاقة أو خصم أي مبلغ.", link: "فتح السلة التجريبية", href: `${root}/cart` },
    { question: "هل يمكن إلغاء طلب أو استرداد مبلغ؟", answer: "لا يوجد طلب حقيقي لإلغائه أو مبلغ لاسترداده. شاشة التأكيد توضّح نتيجة المحاكاة فقط." },
    { question: "هل يمكنني حفظ عنوان التوصيل؟", answer: "لا. العناوين خيالية ولا يمكنك إدخال عنوان أو حفظه في النسخة التجريبية.", link: "عرض عناوين تجريبية", href: `${account}/addresses` },
  ] : [
    { question: "Are orders and tracking real?", answer: "No. The order list and tracking map are static examples. There’s no driver or live delivery.", link: "Preview tracking", href: `${order}/tracking` },
    { question: "How do I try checkout?", answer: "Open the demo cart and continue to checkout. You can try the payment options without entering card details or being charged.", link: "Open demo cart", href: `${root}/cart` },
    { question: "Can I cancel an order or get a refund?", answer: "There’s no real order to cancel or payment to refund. The confirmation screen only shows the result of the simulation." },
    { question: "Can I save a delivery address?", answer: "No. The addresses are fictional, and you can’t enter or save an address in this demo.", link: "View sample addresses", href: `${account}/addresses` },
  ];
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "المساعدة والدعم" : "Help & support"} back={account} backOverride={<Suspense fallback={<DemoAccountBack href={account} locale={locale} />}><HelpBack locale={locale} account={account} order={order} searchParams={searchParams} /></Suspense>} view="demo-help">
    <div className={page.notice}><strong>{ar ? "مساعدة النسخة التجريبية" : "Demo help"}</strong>{ar ? "تشرح هذه الصفحة طريقة استخدام العرض التجريبي. لا تتوفر محادثة مباشرة أو قناة للتواصل مع الدعم." : "This page explains how to use the demo. Live chat and other support channels aren’t available."}</div>
    <div className={styles.layout}>
      <section className={`${page.panel} ${styles.faqs}`}>
        <h2>{ar ? "الأسئلة الشائعة" : "Frequently asked questions"}</h2>
        {faqs.map(faq => <details className={styles.details} key={faq.question}>
          <summary>{faq.question}<span aria-hidden="true"/></summary>
          <div><p>{faq.answer}</p>{faq.href && <Link className={styles.answerLink} href={faq.href}>{faq.link}</Link>}</div>
        </details>)}
      </section>
      <section className={page.panel}>
        <h2>{ar ? "جرّب مسار الطلب" : "Try the demo order flow"}</h2>
        <p>{ar ? "تصفّح القائمة أو افتح طلبًا تجريبيًا لترى كيف تظهر التفاصيل." : "Browse the catalog or open a sample order to see how its details look."}</p>
        <Link className={page.action} href={`${root}/categories`}>{ar ? "تصفّح الأصناف" : "Browse categories"}</Link>
        <Link className={page.action} href={`${root}/orders`}>{ar ? "تصفّح طلبات تجريبية" : "Browse sample orders"}</Link>
      </section>
    </div>
  </DemoAccountPage>;
}

async function HelpBack({ locale, account, order, searchParams }: { locale: AccountLocale; account: string; order: string; searchParams: Query }) {
  const { from } = await searchParams;
  return <DemoAccountBack locale={locale} href={from === "sample-order" ? order : account} />;
}

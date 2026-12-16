import Link from "next/link";
import { ResultsGlyph } from "../search/results-glyph";
import { DarkOrderFeedbackGlyph } from "./dark-order-feedback-glyph";
import styles from "./demo-order-details.module.css";
import feedback from "./dark-order-feedback.module.css";

type Locale = "ar" | "en";

function DemoOrderOutcome({ locale, kind, helpHref }: { locale: Locale; kind: "rating" | "cancellation"; helpHref?: string }) {
  const ar = locale === "ar";
  const rating = kind === "rating";
  const root = ar ? "/ar/dark" : "/en/dark";
  const orders = `${root}/orders`;
  const detail = `${orders}/258741`;
  const back = rating ? detail : orders;
  const title = rating ? (ar ? "معاينة التقييم" : "Review preview") : (ar ? "معاينة الإلغاء" : "Cancellation preview");
  return <main className={styles.screen} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme="dark">
    <div className={`${styles.frame} ${feedback.frame}`}>
      <header className={styles.header}>
        <Link href={back} className={styles.back} aria-label={ar ? "رجوع" : "Back"}><ResultsGlyph name="back" /></Link>
        <div><h1>{title}</h1><p>{ar ? "طلب تجريبي" : "Sample order"} <bdi dir="ltr">#258741</bdi></p></div>
      </header>
      <section className={styles.card} aria-labelledby="outcome-example">
        <h2 id="outcome-example">{rating ? (ar ? "مثال على تقييم الطلب" : "Example order review") : (ar ? "مثال على طلب ملغى" : "Example of a cancelled order")}</h2>
        <p>{rating ? (ar ? "هذا مثال ثابت. لا يمكنك إرسال تقييم من هذه الشاشة." : "This is a static example. You can't submit a review from this screen.") : (ar ? "لم يُلغَ أي طلب حقيقي، ولم يُخصم أي مبلغ أو يُسترد." : "No real order was cancelled, and no payment was charged or refunded.")}</p>
        {rating && <blockquote className={feedback.example}>
          <h3>{ar ? "مطعم إيطاليانو · مطعم تجريبي" : "Italiano Restaurant · Demo restaurant"}</h3>
          <div className={feedback.stars} aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <DarkOrderFeedbackGlyph key={i} name={i === 4 ? "emptyStar" : "star"} />)}</div>
          <p>{ar ? "٤ من ٥ نجوم" : "4 out of 5 stars"}</p>
          <p>{ar ? "البيتزا كانت ساخنة وطازجة." : "The pizza was hot and fresh."}</p>
        </blockquote>}
        <nav className={feedback.actions} aria-label={ar ? "روابط الطلب التجريبي" : "Sample order links"}>
          <Link className={styles.action} href={back}>{rating ? (ar ? "العودة إلى تفاصيل الطلب" : "Back to order details") : (ar ? "العودة إلى الطلبات" : "Back to orders")}</Link>
          {helpHref && <Link className={styles.action} href={helpHref}>{ar ? "مركز المساعدة" : "Help center"}</Link>}
        </nav>
      </section>
    </div>
  </main>;
}

export function DarkRateOrderScreen({ locale = "en" }: { locale?: Locale } = {}) {
  return <DemoOrderOutcome locale={locale} kind="rating" />;
}

export function DarkOrderCancelledScreen({ helpHref, locale = "en" }: { helpHref?: string; locale?: Locale }) {
  return <DemoOrderOutcome locale={locale} kind="cancellation" helpHref={helpHref} />;
}

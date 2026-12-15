import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import status from "../status/status.module.css";
import { DarkOrderHeader } from "./dark-order-details";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkOrderFeedbackGlyph } from "./dark-order-feedback-glyph";
import { DarkArOrderFeedbackGlyph } from "./dark-ar-order-feedback-glyph";
import styles from "./dark-order-feedback.module.css";

type Locale = "ar" | "en";
const tags = [["Hot & fresh",false],["Fair price",true],["Good portion",false],["Great packaging",false],["Fast delivery",true],["Great taste",true]] as const;
const arTags = [["تغليف ممتاز", false], ["توصيل سريع", true], ["طعم لذيذ", true], ["سعر مناسب", true], ["الكمية مناسبة", false], ["ساخن وطازج", false]] as const;
export function DarkRateOrderScreen({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArOrderFeedbackGlyph : DarkOrderFeedbackGlyph;
  return <div className={styles.screen} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme="dark">
    <span className={styles.blob} aria-hidden="true"/><DarkOrderHeader title={ar ? "تقييم الطلب" : "Rate order"} locale={locale} rtlBack={ar ? <DarkArOrderFeedbackGlyph name="rateBack" /> : undefined} back={`${home}/notifications`}/>
    <main className={styles.scroll} tabIndex={0} aria-describedby="demo-rating">
      <p id="demo-rating" className="sr-only">{ar ? "التقييم تجربة محلية. يرجع الزر للرئيسية بدون إرسال أي تقييم." : "Demo rating only. Submit review returns to Home without sending a review."}</p>
      <section className={styles.review}><div className={styles.restaurant}><span><Glyph name="rated"/></span><div><h2>{ar ? "مطعم إيطاليانو" : "Italiano Restaurant"}</h2><p>{ar ? "طلب #258741 · 2 صنف · 52.00 ₪" : "Order #258741 · 2 items · ₪52.00"}</p></div></div><h3>{ar ? "كيف كان طلبك؟" : "How was your order?"}</h3><div className={styles.stars} role="img" aria-label="4 out of 5 stars">{Array.from({length:5},(_,i)=><Glyph key={i} name={i===4?"emptyStar":"star"}/>)}</div><strong>{ar ? "ممتاز! 4 من 5" : "Excellent! 4 out of 5"}</strong></section>
      <section className={styles.feedback}><h2>{ar ? "شو عجبك أكثر؟" : "What did you like most?"}</h2><div className={styles.tags}>{(ar ? arTags : tags).map(([label,active])=><button type="button" aria-pressed={active} disabled key={label}>{label}</button>)}</div></section>
      <label className={styles.note}>{ar ? "أضف ملاحظة (اختياري)" : "Add a note (optional)"}<input readOnly value={ar ? "الأكل كان رائع والمندوب لطيف جدًا 👌" : "The food was amazing and the driver was very kind 👌"}/></label>
      <section className={styles.driver}><span><Glyph name="bike"/></span><div><h2>{ar ? "قيّم المندوب" : "Rate the driver"}</h2><p>{ar ? "أحمد · دراجة نارية" : "Ahmad · Motorbike"}</p></div><div className={styles.stars} role="img" aria-label="5 out of 5 stars">{Array.from({length:5},(_,i)=><Glyph key={i} name="smallStar"/>)}</div></section>
    </main>
    <footer className={styles.footer}><Link href={home} aria-describedby="demo-rating">{ar ? "إرسال التقييم" : "Submit review"}</Link></footer>
  </div>;
}

export function DarkOrderCancelledScreen({ helpHref, locale = "en" }: { helpHref?: string; locale?: Locale }) {
  const ar = locale === "ar";
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArOrderFeedbackGlyph : DarkOrderFeedbackGlyph;
  const support = ar ? "تواصل مع الدعم" : "Contact support";
  return <StatusScreen variant="order-cancelled" theme="dark" locale={locale} title={ar ? "الطلب #258741" : "Order #258741"} backHref={`${home}/orders`} backIcon={ar ? <DarkArOrderFeedbackGlyph name="cancelBack" /> : <DarkOrdersGlyph name="back"/>} visual={<Glyph name="cancelled"/>} heading={ar ? "تم إلغاء طلبك" : "Your order was cancelled"} description={ar ? "رح نرجّع مبلغ 52.00 ₪ لبطاقتك خلال 3–5 أيام عمل. نعتذر عن الإزعاج." : "We'll refund ₪52.00 to your card within 3–5 business days. Sorry for the inconvenience."} descriptionId="demo-refund" footer={<Link className={status.bottomAction} href={home} aria-describedby="demo-cancelled">{ar ? "العودة إلى الرئيسية" : "Back to Home"}</Link>}>
    <span className="sr-only" id="demo-cancelled">{ar ? "هذه شاشة تجريبية. لم يُلغَ أي طلب ولا يوجد مبلغ مسترد." : "This is a demo cancellation screen. No order was cancelled and no refund is due."}</span>
    {helpHref ? <Link className={status.changeMethod} href={helpHref}>{support}</Link> : <button className={status.changeMethod} type="button" disabled>{support}</button>}
  </StatusScreen>;
}

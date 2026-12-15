import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { CONFETTI } from "./confirmation-confetti";
import { ConfirmationGlyph, type ConfirmationGlyphName } from "./confirmation-glyph";
import cart from "./cart.module.css";
import styles from "./confirmation.module.css";

const steps = {
  ar: [["تم الطلب", "done"], ["التحضير", "chef"], ["في الطريق", "bike"], ["التوصيل", "stageHome"]],
  en: [["Ordered", "done"], ["Preparing", "chef"], ["On the way", "bike"], ["Delivery", "stageHome"]],
} as const satisfies Record<"ar" | "en", ReadonlyArray<readonly [string, ConfirmationGlyphName]>>;

export function ConfirmationScreen({ locale = "ar" }: { locale?: "ar" | "en" }) {
  const en = locale === "en";
  return (
    <main className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} aria-describedby="demo-confirmation">
      <div className={styles.frame}>
        <p id="demo-confirmation" className="sr-only">{en ? "This is a demo confirmation. No order was submitted and there is no live tracking." : "هذه شاشة تأكيد تجريبية. لم يُرسل طلب حقيقي ولا يوجد تتبع مباشر."}</p>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <Link className={styles.close} href={en ? "/en" : "/"} aria-label={en ? "Close" : "إغلاق"}><ConfirmationGlyph name="close" /></Link>
        <button className={styles.share} type="button" disabled aria-label={en ? "Share" : "مشاركة"}><ConfirmationGlyph name="share" /></button>
        <div className={styles.celebration} aria-hidden="true">
          <div className={styles.blob} />
          <svg className={styles.confetti} width="390" height="310" viewBox="0 0 390 310">
            {CONFETTI.map(([x,y,w,h,a,b,c,d,opacity,color], index) => <rect key={index} width={w} height={h} rx={Math.min(w,h)/2} transform={`matrix(${a} ${b} ${c} ${d} ${x} ${y})`} fill={color} opacity={opacity} />)}
          </svg>
          <div className={styles.ring}><div><ConfirmationGlyph name="success" /></div></div>
        </div>
        <div className={styles.message}><h1>{en ? "Order confirmed!" : "تم تأكيد طلبك!"}</h1><p>{en ? <>Order <bdi dir="ltr">#258741</bdi> • from 2 restaurants</> : <>رقم الطلب <bdi dir="ltr">#258741</bdi> • من مطعمين</>}</p></div>
        <div className={styles.undo}><span className={styles.undoRing} aria-hidden="true" /><span>{en ? "You can cancel the order within" : "يمكنك إلغاء الطلب خلال"}</span><strong dir="ltr">0:59</strong><button type="button" disabled>{en ? "Cancel" : "إلغاء"}</button></div>
        <section className={styles.statusCard} aria-labelledby="order-status-title">
          <header><div><div className={styles.liveHeading}><h2 id="order-status-title">{en ? "Order status" : "حالة الطلب"}</h2><span className={styles.live}>{en ? "Live" : "مباشر"}</span></div><p>{en ? "The restaurant is receiving your order" : "المطعم يستلم طلبك الآن"}</p></div><div className={styles.eta}><p>{en ? "Estimated arrival" : "الوصول المتوقع"}</p><strong><bdi>25 - 35</bdi><small>{en ? "min" : "دقيقة"}</small></strong></div></header>
          <div className={styles.progress} aria-hidden="true" />
          <ol>{steps[locale].map(([title, icon], index) => <li key={title} data-stage={index} aria-current={index === 1 ? "step" : undefined}><span><ConfirmationGlyph name={icon} /></span>{title}</li>)}</ol>
        </section>
        <button className={styles.note} type="button" disabled><ConfirmationGlyph name="note" />{en ? "Add a note for the driver" : "أضف ملاحظة للمندوب"}</button>
        <div className={styles.actions}>
          <button className={cart.primary} type="button" disabled>{en ? "Track order live" : "تتبع الطلب مباشرة"}<ConfirmationGlyph name="track" /></button>
          <Link className={styles.home} href={en ? "/en" : "/"}>{en ? "Back to home" : "العودة إلى الرئيسية"}<ConfirmationGlyph name="home" /></Link>
        </div>
      </div>
    </main>
  );
}

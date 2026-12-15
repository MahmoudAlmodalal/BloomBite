import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { CONFETTI } from "./confirmation-confetti";
import { ConfirmationGlyph, type ConfirmationGlyphName } from "./confirmation-glyph";
import cart from "./cart.module.css";
import styles from "./confirmation.module.css";

const steps = [["تم الطلب", "done"], ["التحضير", "chef"], ["في الطريق", "bike"], ["التوصيل", "stageHome"]] as const satisfies ReadonlyArray<readonly [string, ConfirmationGlyphName]>;

export function ConfirmationScreen() {
  return (
    <main className={styles.screen} lang="ar" dir="rtl" aria-describedby="demo-confirmation">
      <div className={styles.frame}>
        <p id="demo-confirmation" className="sr-only">هذه شاشة تأكيد تجريبية. لم يُرسل طلب حقيقي ولا يوجد تتبع مباشر.</p>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <Link className={styles.close} href="/" aria-label="إغلاق"><ConfirmationGlyph name="close" /></Link>
        <button className={styles.share} type="button" disabled aria-label="مشاركة"><ConfirmationGlyph name="share" /></button>
        <div className={styles.celebration} aria-hidden="true">
          <div className={styles.blob} />
          <svg className={styles.confetti} width="390" height="310" viewBox="0 0 390 310">
            {CONFETTI.map(([x,y,w,h,a,b,c,d,opacity,color], index) => <rect key={index} width={w} height={h} rx={Math.min(w,h)/2} transform={`matrix(${a} ${b} ${c} ${d} ${x} ${y})`} fill={color} opacity={opacity} />)}
          </svg>
          <div className={styles.ring}><div><ConfirmationGlyph name="success" /></div></div>
        </div>
        <div className={styles.message}><h1>تم تأكيد طلبك!</h1><p>رقم الطلب #258741 • من مطعمين</p></div>
        <div className={styles.undo}><span className={styles.undoRing} aria-hidden="true" /><span>يمكنك إلغاء الطلب خلال</span><strong dir="ltr">0:59</strong><button type="button" disabled>إلغاء</button></div>
        <section className={styles.statusCard} aria-labelledby="order-status-title">
          <header><div><div className={styles.liveHeading}><h2 id="order-status-title">حالة الطلب</h2><span className={styles.live}>مباشر</span></div><p>المطعم يستلم طلبك الآن</p></div><div className={styles.eta}><p>الوصول المتوقع</p><strong><bdi>25 - 35</bdi><small>دقيقة</small></strong></div></header>
          <div className={styles.progress} aria-hidden="true" />
          <ol>{steps.map(([title, icon], index) => <li key={title} data-stage={index} aria-current={index === 1 ? "step" : undefined}><span><ConfirmationGlyph name={icon} /></span>{title}</li>)}</ol>
        </section>
        <button className={styles.note} type="button" disabled><ConfirmationGlyph name="note" />أضف ملاحظة للمندوب</button>
        <div className={styles.actions}>
          <button className={cart.primary} type="button" disabled>تتبع الطلب مباشرة<ConfirmationGlyph name="track" /></button>
          <Link className={styles.home} href="/">العودة إلى الرئيسية<ConfirmationGlyph name="home" /></Link>
        </div>
      </div>
    </main>
  );
}

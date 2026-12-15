import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { CONFETTI, DARK_CONFETTI, DARK_AR_CONFETTI } from "./confirmation-confetti";
import { ConfirmationGlyph, type ConfirmationGlyphName } from "./confirmation-glyph";
import cart from "./cart.module.css";
import styles from "./confirmation.module.css";

const steps = {
  ar: [["تم الطلب", "done"], ["التحضير", "chef"], ["في الطريق", "bike"], ["التوصيل", "stageHome"]],
  en: [["Ordered", "done"], ["Preparing", "chef"], ["On the way", "bike"], ["Delivery", "stageHome"]],
} as const satisfies Record<"ar" | "en", ReadonlyArray<readonly [string, ConfirmationGlyphName]>>;

export function ConfirmationScreen({ locale = "ar", theme = "light" }: { theme?: "light" | "dark"; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const home = en ? (dark ? "/en/dark" : "/en") : arDark ? "/ar/dark" : "/";
  return (
    <main className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme} aria-describedby="demo-confirmation">
      <div className={styles.frame}>
        <p id="demo-confirmation" className="sr-only">{en ? "This is a demo confirmation. No order was submitted and there is no live tracking." : "هذه شاشة تأكيد تجريبية. لم يُرسل طلب حقيقي ولا يوجد تتبع مباشر."}</p>
        <div className={`${cart.status} ${styles.status}`} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <Link className={styles.close} href={home} aria-label={en ? "Close" : "إغلاق"}><ConfirmationGlyph arDark={arDark} dark={dark} name="close" /></Link>
        <button className={styles.share} type="button" disabled aria-label={en ? "Share" : "مشاركة"}><ConfirmationGlyph arDark={arDark} dark={dark} name="share" /></button>
        <div className={styles.celebration} aria-hidden="true">
          <div className={styles.blob} />
          {dark && <div className={styles.glow} />}
          <svg className={styles.confetti} width="390" height="310" viewBox="0 0 390 310">
            {(arDark ? DARK_AR_CONFETTI : dark ? DARK_CONFETTI : CONFETTI).map(([x,y,w,h,a,b,c,d,opacity,color], index) => <rect key={index} width={w} height={h} rx={Math.min(w,h)/2} transform={`matrix(${a} ${b} ${c} ${d} ${x} ${y})`} fill={color} opacity={opacity} />)}
          </svg>
          <div className={styles.ring}><div><ConfirmationGlyph arDark={arDark} dark={dark} name="success" /></div></div>
        </div>
        <div className={styles.message}><h1>{en ? "Order confirmed!" : "تم تأكيد طلبك!"}</h1><p>{en ? <>Order <bdi dir="ltr">#258741</bdi> • from 2 restaurants</> : <>رقم الطلب <bdi dir="ltr">#258741</bdi> • من مطعمين</>}</p></div>
        <div className={styles.undo}><span className={styles.undoRing} aria-hidden="true" /><span>{en ? "You can cancel the order within" : "يمكنك إلغاء الطلب خلال"}</span><strong dir="ltr">0:59</strong><button type="button" disabled>{en ? "Cancel" : "إلغاء"}</button></div>
        <section className={styles.statusCard} aria-labelledby="order-status-title">
          <header><div><div className={styles.liveHeading}><h2 id="order-status-title">{en ? "Order status" : "حالة الطلب"}</h2><span className={styles.live}>{en ? "Live" : "مباشر"}</span></div><p>{en ? "The restaurant is receiving your order" : "المطعم يستلم طلبك الآن"}</p></div><div className={styles.eta}><p>{en ? "Estimated arrival" : "الوصول المتوقع"}</p><strong><bdi>25 - 35</bdi><small>{en ? "min" : "دقيقة"}</small></strong></div></header>
          <div className={styles.progress} aria-hidden="true" />
          <ol>{steps[locale].map(([title, icon], index) => <li key={title} data-stage={index} aria-current={index === 1 ? "step" : undefined}><span><ConfirmationGlyph arDark={arDark} dark={dark} name={icon} /></span>{title}</li>)}</ol>
        </section>
        <button className={styles.note} type="button" disabled><ConfirmationGlyph arDark={arDark} dark={dark} name="note" />{en ? "Add a note for the driver" : "أضف ملاحظة للمندوب"}</button>
        <div className={styles.actions}>
          <button className={cart.primary} type="button" disabled>{en ? "Track order live" : "تتبع الطلب مباشرة"}<ConfirmationGlyph arDark={arDark} dark={dark} name="track" /></button>
          <Link className={styles.home} href={home}>{en ? (dark ? "Back to Home" : "Back to home") : "العودة إلى الرئيسية"}<ConfirmationGlyph arDark={arDark} dark={dark} name="home" /></Link>
        </div>
      </div>
    </main>
  );
}

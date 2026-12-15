import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkOrderDetailGlyph } from "./dark-order-detail-glyph";
import { DarkArOrderDetailGlyph } from "./dark-ar-order-detail-glyph";
import styles from "./dark-order-details.module.css";

type Locale = "ar" | "en";
const prefix = "/en/dark";
const orderHref = `${prefix}/orders/258741`;
export const darkTrackingHref = `${orderHref}/tracking`;
const items = [["search/napoli.jpg","Margherita Pizza – Italiano Restaurant","Medium • Classic crust","22.00"],["account/pasta-alfredo.jpg","Pasta Alfredo – Italiano Restaurant","Regular size","25.00"]] as const;

export function DarkOrderStatusBar() { return <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal"/></div>; }
export function DarkOrderHeader({ title, back, subtitle, accessory, locale = "en", rtlBack }: { locale?: Locale; rtlBack?: ReactNode; title: string; back: string; subtitle?: string; accessory?: ReactNode }) {
  return <header className={styles.header}><DarkOrderStatusBar/><div className={styles.title} data-subtitle={!!subtitle}><h1>{title}</h1>{subtitle && <small>{subtitle}</small>}</div><Link className={styles.back} href={back} aria-label={locale === "ar" ? "رجوع" : "Back"}>{rtlBack ?? (locale === "ar" ? <DarkArOrderDetailGlyph name="back" /> : <DarkOrdersGlyph name="back"/>) }</Link>{accessory}</header>;
}
function Money({ value, discount = false }: { value: string; discount?: boolean }) { return <bdi data-discount={discount}><strong>{value}</strong><small>₪</small></bdi>; }
function Support({ href, className, name, children }: { href?: string; className: string; name?: string; children: ReactNode }) { return href ? <Link href={href} className={className} aria-label={name}>{children}</Link> : <button disabled className={className} aria-label={name}>{children}</button>; }

export function DarkOrderDetails({ helpHref, locale = "en" }: { helpHref?: string; locale?: Locale }) {
  const ar = locale === "ar";
  const root = ar ? "/ar/dark" : prefix;
  const Glyph = ar ? DarkArOrderDetailGlyph : DarkOrderDetailGlyph;
  return <div className={styles.screen} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}>
    <DarkOrderHeader title={ar ? "تفاصيل الطلب" : "Order details"} locale={locale} subtitle="#258741" back={`${root}/orders`} accessory={<Support href={helpHref} className={styles.headerHelp} name={ar ? "المساعدة" : "Help"}><Glyph name="help"/></Support>}/>
    <main className={styles.scroll} tabIndex={0}>
      <section className={`${styles.card} ${styles.orderStatus}`}><div><h2>{ar ? "جاري التوصيل" : "Out for delivery"}</h2><p>{ar ? "يصل خلال 12 - 18 دقيقة" : "Arrives in 12 - 18 min"}</p></div><Link href={`${root}/orders/258741/tracking`}>{ar ? "تتبع" : "Track"}<Glyph name="pin"/></Link></section>
      <section className={styles.card}><h2>{ar ? "الأصناف (2)" : "Items (2)"}</h2>{(ar ? [["search/napoli.jpg", "بيتزا مارغريتا – مطعم إيطاليانو", "وسط • عجينة تقليدية", "22.00"], ["account/pasta-alfredo.jpg", "باستا ألفريدو – مطعم إيطاليانو", "حجم عادي", "25.00"]] : items).map(([photo,name,detail,price])=><article className={styles.item} key={name}><span><Image src={`/bloombite/${photo}`} fill sizes="56px" alt=""/></span><div><h3 title={name}>{name}</h3><p>{detail}</p></div><div><strong>{price}</strong><small>x1</small></div></article>)}</section>
      <section className={`${styles.card} ${styles.bill}`}><h2>{ar ? "ملخص الدفع" : "Payment summary"}</h2>{(ar ? [["مجموع الطلبات", "47.00"], ["رسوم التوصيل", "10.00"], ["الخصم", "5.00-"]] : [["Subtotal","47.00"],["Delivery fee","10.00"],["Discount","5.00-"]]).map(([label,value])=><div className={styles.line} key={label}><span>{label}</span><Money value={value} discount={value.endsWith("-")}/></div>)}<hr/><div className={styles.total}><strong>{ar ? "الإجمالي" : "Total"}</strong><Money value="52.00"/></div></section>
      <section className={`${styles.card} ${styles.meta}`} aria-label={ar ? "معلومات التوصيل والدفع" : "Delivery and payment information"}>{(ar ? [["عنوان التوصيل", "البيت – حي الرمال، شارع الشهداء", "address"], ["طريقة الدفع", "بطاقة بنكية •••• 4821", "card"], ["وقت الطلب", "12 ديسمبر، 08:24 م", "time"]] : [["Delivery address","Home – Al Rimal, Al Shuhada St.","address"],["Payment method","Bank card •••• 4821","card"],["Order time","Dec 12, 08:24 PM","time"]]).map(([label,value,icon])=><div key={label}><span><Glyph name={icon as "address"|"card"|"time"}/></span><div><small>{label}</small><strong>{value}</strong></div></div>)}</section>
    </main>
    <footer className={styles.actions}><Link href={`${root}/cart`}>{ar ? "إعادة الطلب" : "Reorder"}<Glyph name="undo"/></Link><Support href={helpHref} className={styles.getHelp}>{ar ? "مساعدة في الطلب" : "Get help with order"}<Glyph name="helpSmall"/></Support></footer>
  </div>;
}

export function DarkLiveTracking({ helpHref, locale = "en" }: { helpHref?: string; locale?: Locale }) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArOrderDetailGlyph : DarkOrderDetailGlyph;
  const detail = ar ? "/ar/dark/orders/258741" : orderHref;
  return <main className={`${styles.screen} ${styles.tracking}`} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme="dark" aria-describedby="demo-tracking">
    <p className="sr-only" id="demo-tracking">{ar ? "هذه تجربة محلية بدون تتبع مباشر أو اتصال بالمندوب." : "This is a static demo. There is no live location, delivery, or driver contact."}</p>
    <div className={styles.map} aria-hidden="true"><span className={styles.mapChef}><Glyph name="mapChef"/></span><span className={styles.mapHome}><Glyph name="mapHome"/></span><span className={styles.mapRider}><Glyph name="rider"/></span></div>
    <DarkOrderStatusBar/><Link className={styles.back} href={detail} aria-label={ar ? "رجوع" : "Back"}>{ar ? <DarkArOrderDetailGlyph name="back" /> : <DarkOrdersGlyph name="back"/>}</Link><button disabled className={styles.share} aria-label={ar ? "مشاركة" : "Share"}><Glyph name="share"/></button><div className={styles.titlePill}><h1>{ar ? "تتبع الطلب" : "Track order"}</h1><small>#258741</small></div><button className={styles.recenter} disabled aria-label={ar ? "إعادة التوسيط" : "Recenter"}><Glyph name="recenter"/></button>
    <section className={styles.sheet}><span className={styles.handle}/><div className={styles.eta}><div><h2>{ar ? "المندوب في الطريق إليك" : "Your driver is on the way"}</h2><p>{ar ? "وصل المطعم واستلم طلبك قبل 4 دقائق" : "Picked up your order from the restaurant 4 min ago"}</p></div><strong>12-18<small>{ar ? "دقيقة" : "min"}</small></strong></div><div className={styles.progress}/><ol className={styles.steps}>{(ar ? [["تم الطلب", "done"], ["التحضير", "done"], ["في الطريق", "activeBike"], ["التوصيل", "stageHome"]] : [["Ordered","done"],["Preparing","done"],["On the way","activeBike"],["Delivery","stageHome"]]).map(([label,icon],i)=><li data-stage={i} key={label}><span><Glyph name={icon as "done"|"activeBike"|"stageHome"}/></span>{label}</li>)}</ol>
    <div className={styles.driver}><b>{ar ? "أ" : "A"}</b><div><h3>{ar ? "أحمد – مندوب التوصيل" : "Ahmad \u2013 Delivery driver"}</h3><p><Glyph name="driverStar"/>4.9 <span>{ar ? "• دراجة نارية 4-1287" : "\u2022 Motorbike 4-1287"}</span></p></div><Support href={helpHref} className={styles.chat} name={ar ? "دردشة" : "Chat"}><Glyph name="chat"/></Support><button className={styles.call} disabled aria-label={ar ? "اتصال" : "Call"}><Glyph name="phone"/></button></div>
    <Link className={styles.summary} href={detail}><Glyph name="receipt"/><span><strong>{ar ? "تفاصيل الطلب" : "Order details"}</strong><small>{ar ? "2 صنف • 52.00 ₪ • بطاقة بنكية" : "2 items \u2022 \u20aa52.00 \u2022 Bank card"}</small></span><Glyph name="chevron"/></Link></section>
  </main>;
}

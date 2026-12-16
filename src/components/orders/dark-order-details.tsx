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
    <DarkOrderHeader title={ar ? "تفاصيل الطلب" : "Order details"} locale={locale} subtitle={ar ? "طلب تجريبي #258741" : "Sample order #258741"} back={`${root}/orders`} accessory={<Support href={helpHref} className={styles.headerHelp} name={ar ? "المساعدة" : "Help"}><Glyph name="help"/></Support>}/>
    <main className={styles.scroll} tabIndex={0}>
      <section className={`${styles.card} ${styles.orderStatus}`}><div><h2>{ar ? "حالة تجريبية: في الطريق" : "Example status: on the way"}</h2><p>{ar ? "لا يوجد توصيل حقيقي" : "No real delivery"}</p></div><Link href={`${root}/orders/258741/tracking`}>{ar ? "معاينة التتبّع" : "Tracking preview"}<Glyph name="pin"/></Link></section>
      <section className={styles.card}><h2>{ar ? "الأصناف (2)" : "Items (2)"}</h2>{(ar ? [["search/napoli.jpg", "بيتزا مارغريتا – مطعم إيطاليانو", "وسط • عجينة تقليدية", "22.00"], ["account/pasta-alfredo.jpg", "باستا ألفريدو – مطعم إيطاليانو", "حجم عادي", "25.00"]] : items).map(([photo,name,detail,price])=><article className={styles.item} key={name}><span><Image src={`/bloombite/${photo}`} fill sizes="56px" alt=""/></span><div><h3 title={name}>{name}</h3><p>{detail}</p></div><div><strong>{price}</strong><small>x1</small></div></article>)}</section>
      <section className={`${styles.card} ${styles.bill}`}><h2>{ar ? "ملخص دفع تجريبي" : "Sample payment summary"}</h2>{(ar ? [["مجموع الطلبات", "47.00"], ["رسوم التوصيل", "10.00"], ["الخصم", "5.00-"]] : [["Subtotal","47.00"],["Delivery fee","10.00"],["Discount","5.00-"]]).map(([label,value])=><div className={styles.line} key={label}><span>{label}</span><Money value={value} discount={value.endsWith("-")}/></div>)}<hr/><div className={styles.total}><strong>{ar ? "الإجمالي" : "Total"}</strong><Money value="52.00"/></div></section>
      <section className={`${styles.card} ${styles.meta}`} aria-label={ar ? "معلومات التوصيل والدفع" : "Delivery and payment information"}>{(ar ? [["عنوان التوصيل", "البيت – حي الرمال، شارع الشهداء", "address"], ["طريقة الدفع", "بطاقة بنكية تجريبية", "card"], ["وقت الطلب", "12 ديسمبر، 08:24 م", "time"]] : [["Delivery address","Home – Al Rimal, Al Shuhada St.","address"],["Payment method","Sample bank card","card"],["Order time","Dec 12, 08:24 PM","time"]]).map(([label,value,icon])=><div key={label}><span><Glyph name={icon as "address"|"card"|"time"}/></span><div><small>{label}</small><strong>{value}</strong></div></div>)}</section>
    </main>
    <footer className={styles.actions}><Link href={`${root}/cart`}>{ar ? "عرض السلة التجريبية" : "View demo cart"}<Glyph name="receipt"/></Link><Support href={helpHref} className={styles.getHelp}>{ar ? "مركز المساعدة" : "Help center"}<Glyph name="helpSmall"/></Support></footer>
  </div>;
}

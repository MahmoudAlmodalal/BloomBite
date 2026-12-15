"use client";
import { useState } from "react";
import { DarkAccountShell } from "./dark-account-shell";
import { DarkSupportGlyph } from "./dark-support-glyph";
import { DarkArCouponsGlyph } from "./dark-ar-coupons-glyph";
import styles from "./dark-support.module.css";

const coupons = [
  ["BLOOM15","15% OFF","On your first order • up to ₪25","Ends Dec 31","ticket"],
  ["FREEDEL","Free delivery","For orders over ₪50","Ends in 3 days","deliveryTicket"],
  ["PIZZA30","30% off pizza","From selected restaurants","Ends tonight","pizzaTicket"],
] as const;
const arCoupons = [["BLOOM15", "خصم 15%", "على أول طلب لك • حتى 25 ₪", "ينتهي 31 ديسمبر", "ticket"], ["FREEDEL", "توصيل مجاني", "للطلبات فوق 50 ₪", "ينتهي خلال 3 أيام", "deliveryTicket"], ["PIZZA30", "خصم 30% على البيتزا", "من مطاعم مختارة", "ينتهي الليلة", "pizzaTicket"]] as const;
export function DarkCoupons({ locale = "en" }: { locale?: "ar" | "en" } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArCouponsGlyph : DarkSupportGlyph;
  const [message,setMessage]=useState("");
  async function copy(code: string) {
    try { await navigator.clipboard.writeText(code);setMessage(ar ? `تم نسخ ${code}` : `${code} copied`); }
    catch { setMessage(ar ? `تعذّر نسخ ${code}. حدّد الكود لنسخه.` : `Could not copy ${code}. Select the code to copy it.`); }
  }
  return <DarkAccountShell title={ar ? "العروض والكوبونات" : "Offers & coupons"} locale={locale} variant="coupons">
    <p className="sr-only" id="demo-coupon">{ar ? "هذه أكواد تجريبية لا تغيّر إجمالي السلة." : "These are Figma demo codes, not live offers. They do not change the cart total."}</p>
    <div className={styles.promo} aria-describedby="demo-coupon"><Glyph name="promo"/><input type="text" placeholder={ar ? "أدخل كود الخصم" : "Enter promo code"} aria-label={ar ? "أدخل كود الخصم" : "Enter promo code"} autoComplete="off" spellCheck={false}/><button disabled>{ar ? "تطبيق" : "Apply"}</button></div>
    <section className={styles.coupons}><h2>{ar ? "كوبونات متاحة لك" : "Available coupons"}</h2>{(ar ? arCoupons : coupons).map(([code,title,rule,expiry,icon])=><article key={code} className={styles.coupon} data-kind={icon}><div><h3><span><Glyph name={icon}/></span>{title}</h3><p>{rule}</p><small>{expiry}</small></div><div className={styles.stub}><bdi>{code}</bdi><button type="button" onClick={()=>copy(code)} aria-label={ar ? `نسخ ${code}` : `Copy ${code}`}>{ar ? "نسخ" : "Copy"}<Glyph name="copy"/></button></div></article>)}</section>
    <p className="sr-only" role="status">{message}</p>
  </DarkAccountShell>;
}

"use client";
import { useState } from "react";
import { DarkAccountShell } from "./dark-account-shell";
import { DarkSupportGlyph as Glyph } from "./dark-support-glyph";
import styles from "./dark-support.module.css";

const coupons = [
  ["BLOOM15","15% OFF","On your first order • up to ₪25","Ends Dec 31","ticket"],
  ["FREEDEL","Free delivery","For orders over ₪50","Ends in 3 days","deliveryTicket"],
  ["PIZZA30","30% off pizza","From selected restaurants","Ends tonight","pizzaTicket"],
] as const;
export function DarkCoupons() {
  const [message,setMessage]=useState("");
  async function copy(code: string) {
    try { await navigator.clipboard.writeText(code);setMessage(`${code} copied`); }
    catch { setMessage(`Could not copy ${code}. Select the code to copy it.`); }
  }
  return <DarkAccountShell title="Offers & coupons" variant="coupons">
    <p className="sr-only" id="demo-coupon">These are Figma demo codes, not live offers. They do not change the cart total.</p>
    <div className={styles.promo} aria-describedby="demo-coupon"><Glyph name="promo"/><input type="text" placeholder="Enter promo code" aria-label="Enter promo code" autoComplete="off" spellCheck={false}/><button disabled>Apply</button></div>
    <section className={styles.coupons}><h2>Available coupons</h2>{coupons.map(([code,title,rule,expiry,icon])=><article key={code} className={styles.coupon} data-kind={icon}><div><h3><span><Glyph name={icon}/></span>{title}</h3><p>{rule}</p><small>{expiry}</small></div><div className={styles.stub}><bdi>{code}</bdi><button type="button" onClick={()=>copy(code)} aria-label={`Copy ${code}`}>Copy<Glyph name="copy"/></button></div></article>)}</section>
    <p className="sr-only" role="status">{message}</p>
  </DarkAccountShell>;
}

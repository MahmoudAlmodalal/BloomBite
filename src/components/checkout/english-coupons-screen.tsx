"use client";

import Link from "next/link";
import { useState } from "react";
import { HomeGlyph } from "../home/home-glyph";
import status from "../status/status.module.css";
import cart from "./cart.module.css";
import { CouponsGlyph } from "./coupons-glyph";
import styles from "./coupons.module.css";

const coupons = [
  ["BLOOM15", "15% OFF", "On your first order • up to ₪25", "Ends Dec 31", "#ec0800"],
  ["FREEDEL", "Free delivery", "For orders over ₪50", "Ends in 3 days", "#15803d"],
  ["PIZZA30", "30% off pizza", "From selected restaurants", "Ends tonight", "#92400e"],
] as const;

export function EnglishCouponsScreen() {
  const [notice, setNotice] = useState("");
  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`${code} copied`);
    } catch {
      setNotice(`Could not copy ${code}. Select the code to copy it.`);
    }
  }
  return <div className={status.screen} lang="en" dir="ltr" data-theme="light">
    <div className={status.frame}>
      <span aria-hidden="true" className={status.blob} />
      <header className={status.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Offers & coupons</h1><Link href="/en/cart" className={status.back} aria-label="Back"><CouponsGlyph name="back" /></Link>
      </header>
      <main className={styles.main} tabIndex={0} aria-describedby="coupon-demo-note">
        <p className="sr-only" id="coupon-demo-note">These are demo codes from the design, not live offers. The cart total does not change.</p>
        <div className={styles.codeEntry}>
          <CouponsGlyph name="ticket" /><input type="text" aria-label="Enter promo code" placeholder="Enter promo code" autoComplete="off" spellCheck={false} />
          <button type="button" disabled>Apply</button>
        </div>
        <h2>Available coupons</h2>
        <ul className={styles.coupons}>
          {coupons.map(([code, headline, detail, expiry, paint]) => <li className={styles.coupon} key={code}>
            <div className={styles.details}>
              <h3><span style={{ background: paint }}><CouponsGlyph name="offer" /></span>{headline}</h3><p>{detail}</p><small>{expiry}</small>
            </div>
            <div className={styles.stub} dir="ltr">
              <bdi>{code}</bdi><button type="button" aria-label={`Copy ${code}`} onClick={() => copyCode(code)}><CouponsGlyph name="copy" />Copy</button>
            </div>
          </li>)}
        </ul>
        <p className="sr-only" role="status">{notice}</p>
      </main>
    </div>
  </div>;
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { HomeGlyph } from "../home/home-glyph";
import status from "../status/status.module.css";
import cart from "./cart.module.css";
import { CouponsGlyph } from "./coupons-glyph";
import styles from "./coupons.module.css";

const coupons = [
  ["BLOOM15", "خصم 15%", "على أول طلب لك • حتى 25 ₪", "ينتهي 31 ديسمبر", "#ec0800"],
  ["FREEDEL", "توصيل مجاني", "للطلبات فوق 50 ₪", "ينتهي خلال 3 أيام", "#15803d"],
  ["PIZZA30", "خصم 30% على البيتزا", "من مطاعم مختارة", "ينتهي الليلة", "#92400e"],
] as const;

export function CouponsScreen() {
  const [notice, setNotice] = useState("");
  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`تم نسخ ${code}`);
    } catch {
      setNotice(`تعذّر نسخ ${code}. يمكنك تحديد الرمز ونسخه.`);
    }
  }
  return <div className={status.screen} lang="ar" dir="rtl" data-theme="light">
    <div className={status.frame}>
      <span aria-hidden="true" className={status.blob} />
      <header className={status.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>العروض والكوبونات</h1><Link href="/cart" className={status.back} aria-label="رجوع"><CouponsGlyph name="back" /></Link>
      </header>
      <main className={styles.main} tabIndex={0} aria-describedby="coupon-demo-note">
        <p className="sr-only" id="coupon-demo-note">هذه أكواد تجريبية من التصميم، وليست عروضًا سارية. لا تتغير قيمة السلة.</p>
        <div className={styles.codeEntry}>
          <CouponsGlyph name="ticket" /><input type="text" aria-label="أدخل كود الخصم" placeholder="أدخل كود الخصم" autoComplete="off" spellCheck={false} />
          <button type="button" disabled>تطبيق</button>
        </div>
        <h2>كوبونات متاحة لك</h2>
        <ul className={styles.coupons}>
          {coupons.map(([code, headline, detail, expiry, paint]) => <li className={styles.coupon} key={code}>
            <div className={styles.details}>
              <h3><span style={{ background: paint }}><CouponsGlyph name="offer" /></span>{headline}</h3><p>{detail}</p><small>{expiry}</small>
            </div>
            <div className={styles.stub} dir="ltr">
              <bdi>{code}</bdi><button type="button" aria-label={`نسخ ${code}`} onClick={() => copyCode(code)}><CouponsGlyph name="copy" />نسخ</button>
            </div>
          </li>)}
        </ul>
        <p className="sr-only" role="status">{notice}</p>
      </main>
    </div>
  </div>;
}

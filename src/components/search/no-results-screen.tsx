import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import cart from "../checkout/cart.module.css";
import { NoResultsGlyph } from "./no-results-glyph";
import styles from "./no-results.module.css";

export function NoResultsScreen() {
  return (
    <div className={styles.screen} lang="ar" dir="rtl" data-theme="light">
      <div className={styles.frame}>
        <span aria-hidden="true" className={styles.blob} />
        <header className={styles.header}>
          <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
          <h1>البحث</h1><Link href="/search" className={styles.back} aria-label="رجوع"><NoResultsGlyph name="back" /></Link>
        </header>
        <main id="no-results" className={styles.content}>
          <div className={styles.illustration} aria-hidden="true">
            <div className={styles.ring}><div><NoResultsGlyph name="empty" /></div></div>
            <span /><span /><span /><span />
          </div>
          <h2>ما لقينا نتائج لـ &quot;سوشي نباتي&quot;</h2>
          <p>جرّب كلمات ثانية أو اختر من الأصناف الأكثر طلبًا.</p>
          <ul className={styles.chips} aria-label="الأصناف المقترحة">
            {["بيتزا", "برجر", "شاورما"].map((label) => <li key={label}><button type="button" disabled>{label}</button></li>)}
          </ul>
        </main>
        <footer className={styles.bottom}><Link href="/categories?from=no-results">تصفّح كل الأصناف</Link></footer>
      </div>
    </div>
  );
}

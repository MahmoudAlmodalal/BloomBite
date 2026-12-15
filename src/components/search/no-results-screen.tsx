import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { NoResultsGlyph } from "./no-results-glyph";

export function NoResultsScreen() {
  return <StatusScreen variant="no-results" title="البحث" backHref="/search" backIcon={<NoResultsGlyph name="back" />} visual={<NoResultsGlyph name="empty" />}
    heading={<>ما لقينا نتائج لـ &quot;سوشي نباتي&quot;</>} description="جرّب كلمات ثانية أو اختر من الأصناف الأكثر طلبًا." contentId="no-results"
    footer={<Link className={styles.bottomAction} href="/categories?from=no-results">تصفّح كل الأصناف</Link>}>
    <ul className={styles.chips} aria-label="الأصناف المقترحة">
      {["بيتزا", "برجر", "شاورما"].map((label) => <li key={label}><button type="button" disabled>{label}</button></li>)}
    </ul>
  </StatusScreen>;
}

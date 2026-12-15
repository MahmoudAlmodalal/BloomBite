import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { NoResultsGlyph } from "./no-results-glyph";

export function NoResultsScreen({ locale = "ar", englishCategoriesHref, theme = "light" }: { locale?: "ar" | "en"; englishCategoriesHref?: string; theme?: "light" | "dark" }) {
  const en = locale === "en";
  const label = en ? "Browse all categories" : "تصفّح كل الأصناف";
  const href = en ? englishCategoriesHref : "/categories?from=no-results";
  return <StatusScreen theme={theme} locale={locale} variant="no-results" title={en ? "Search" : "البحث"} backHref={en ? (theme === "dark" ? "/en/dark/search" : "/en/search") : "/search"} backIcon={<NoResultsGlyph name="back" />} visual={<NoResultsGlyph name="empty" />}
    heading={en ? 'No results for "vegan sushi"' : <>ما لقينا نتائج لـ &quot;سوشي نباتي&quot;</>} description={en ? "Try different words or pick from popular categories." : "جرّب كلمات ثانية أو اختر من الأصناف الأكثر طلبًا."} contentId="no-results"
    footer={href ? <Link className={styles.bottomAction} href={href}>{label}</Link> : <button type="button" className={styles.bottomAction} disabled>{label}</button>}>
    <ul className={styles.chips} aria-label={en ? "Suggested categories" : "الأصناف المقترحة"}>
      {(en ? ["Pizza", "Burger", "Shawarma"] : ["بيتزا", "برجر", "شاورما"]).map((label) => <li key={label}><button type="button" disabled>{label}</button></li>)}
    </ul>
  </StatusScreen>;
}

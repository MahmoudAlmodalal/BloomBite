import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import nav from "../home/home.module.css";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { EmptyCartGlyph } from "./empty-cart-glyph";

function EmptyCartNav() {
  return <div className={nav.navFade}>
    <nav className={nav.nav} dir="ltr" aria-label="التنقل الرئيسي">
      <button className={nav.tab} type="button" disabled><HomeGlyph name="account" /><span dir="rtl">حسابي</span></button>
      <button className={nav.tab} type="button" disabled><HomeGlyph name="orders" /><span dir="rtl">الطلبات</span></button>
      <span className={`${nav.currentTab} ${styles.activeCart}`} aria-current="page" dir="rtl"><EmptyCartGlyph name="cartActive" />السلة</span>
      <Link className={nav.tab} href="/"><EmptyCartGlyph name="homeInactive" /><span dir="rtl">الرئيسية</span></Link>
    </nav><span className={nav.homeIndicator} aria-hidden="true" />
  </div>;
}

export function EmptyCartScreen() {
  return <StatusScreen variant="empty-cart" title="السلة" backHref="/" backIcon={<EmptyCartGlyph name="back" />} visual={<EmptyCartGlyph name="bag" />}
    heading="سلتك فاضية" description="شكلك لسا ما اخترت أكلك. تصفّح المطاعم وأضف وجباتك المفضلة للسلة." contentId="empty-cart" footer={<EmptyCartNav />}>
    <Link className={styles.emptyCta} href="/">تصفّح المطاعم</Link>
  </StatusScreen>;
}

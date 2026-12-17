import Link from "next/link";
import type { Ref } from "react";
import { HomeNav } from "../home/home-nav";
import { HomeGlyph } from "../home/home-glyph";
import nav from "../home/home.module.css";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { CartDarkArGlyph } from "./cart-dark-ar-glyph";
import { EmptyCartGlyph } from "./empty-cart-glyph";

function EmptyCartNav({ locale = "ar" }: { locale?: "ar" | "en" }) {
  const en = locale === "en";
  return <div className={nav.navFade}>
    <nav className={nav.nav} dir="ltr" aria-label={en ? "Main navigation" : "التنقل الرئيسي"}>
      <button className={nav.tab} type="button" disabled><HomeGlyph name="account" /><span dir={en ? "ltr" : "rtl"}>{en ? "Account" : "حسابي"}</span></button>
      <button className={nav.tab} type="button" disabled><HomeGlyph name="orders" /><span dir={en ? "ltr" : "rtl"}>{en ? "Orders" : "الطلبات"}</span></button>
      <span className={`${nav.currentTab} ${styles.activeCart}`} aria-current="page" dir={en ? "ltr" : "rtl"}><EmptyCartGlyph name="cartActive" />{en ? "Cart" : "السلة"}</span>
      <Link className={nav.tab} href={en ? "/en" : "/"}><EmptyCartGlyph name="homeInactive" /><span dir={en ? "ltr" : "rtl"}>{en ? "Home" : "الرئيسية"}</span></Link>
    </nav><span className={nav.homeIndicator} aria-hidden="true" />
  </div>;
}

export function EmptyCartScreen({ locale = "ar", theme = "light", browseRef }: { locale?: "ar" | "en"; theme?: "light" | "dark"; browseRef?: Ref<HTMLAnchorElement> }) {
  const en = locale === "en";
  const arDark = !en && theme === "dark";
  const home = en ? (theme === "dark" ? "/en/dark" : "/en") : arDark ? "/ar/dark" : "/";
  return <StatusScreen variant="empty-cart" title={en ? "Cart" : "السلة"} locale={locale} theme={theme} backHref={home} backIcon={arDark ? <CartDarkArGlyph name="emptyBack" /> : <EmptyCartGlyph name="back" />} visual={arDark ? <CartDarkArGlyph name="bag" /> : <EmptyCartGlyph name="bag" />}
    heading={en ? "Your cart is empty" : "سلتك فاضية"} description={en ? "Looks like you haven't picked anything yet. Browse restaurants and add your favorite meals." : "شكلك لسا ما اخترت أكلك. تصفّح المطاعم وأضف وجباتك المفضلة للسلة."} contentId="empty-cart" footer={theme === "dark" ? <HomeNav locale={locale} active="cart" homeHref={home} ordersHref={en ? "/en/dark/orders" : "/ar/dark/orders"} accountHref={en ? "/en/dark/account" : "/ar/dark/account"} cartCount={0} /> : <EmptyCartNav locale={locale} />}>
    <Link ref={browseRef} className={styles.emptyCta} href={home}>{en ? "Browse restaurants" : "تصفّح المطاعم"}</Link>
  </StatusScreen>;
}

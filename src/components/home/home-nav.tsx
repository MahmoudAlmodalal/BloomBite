import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const tabs = [
  { key: "account", label: "حسابي" },
  { key: "orders", label: "الطلبات" },
  { key: "cart", label: "السلة" },
] as const;

type HomeNavProps = {
  cartCount: number;
  active?: "home" | (typeof tabs)[number]["key"];
  locale?: "ar" | "en";
  ordersHref?: string;
  accountHref?: string;
  cartHref?: string;
  homeHref?: string;
  onTab?: (tab: (typeof tabs)[number]["key"]) => void;
};

export function HomeNav({ cartCount, active = "home", cartHref, homeHref, ordersHref, accountHref, onTab, locale = "ar" }: HomeNavProps) {
  const en = locale === "en";
  const order = en ? [...tabs].reverse() : tabs;
  const home = en ? "Home" : "الرئيسية";
  const current = active === "home" ? (homeHref ? <Link href={homeHref} className={styles.currentTab} dir={en ? "ltr" : "rtl"}><HomeGlyph name="home" />{home}</Link> :
    <span aria-current="page" className={styles.currentTab} dir={en ? "ltr" : "rtl"}><HomeGlyph name="home" />{home}</span>) : (homeHref ? <Link href={homeHref} className={styles.tab} dir={en ? "ltr" : "rtl"}><HomeGlyph name="home" />{home}</Link> :
    <button type="button" className={styles.tab} disabled><HomeGlyph name="home" />{home}</button>);
  return (
    <div className={styles.navFade} lang={locale}>
      <nav className={styles.nav} aria-label={en ? "Main navigation" : "التنقل الرئيسي"} dir="ltr">
        {en && current}
        {order.map(({ key, label: arabic }) => {
          const label = en ? ({ account: "Account", orders: "Orders", cart: "Cart" })[key] : arabic;
          const href = ({ cart: cartHref, orders: ordersHref, account: accountHref })[key];
          const accessibleName = key === "cart" && cartCount > 0 ? `${label} (${cartCount})` : label;
          const content = <>
            <span className={styles.tabIcon}>
              <HomeGlyph name={key} />
              {key === "cart" && cartCount > 0 && <span className={styles.badge} aria-hidden="true">{cartCount}</span>}
            </span>
            <span dir={en ? "ltr" : "rtl"}>{label}</span>
          </>;
          if (active === key) return href ? <Link href={href} key={key} aria-current="page" className={styles.currentTab} dir={en ? "ltr" : "rtl"}>{content}</Link> : <span key={key} aria-current="page" className={styles.currentTab} dir={en ? "ltr" : "rtl"}>{content}</span>;
          return href ? <Link key={key} href={href} className={styles.tab} aria-label={accessibleName}>{content}</Link> :
            <button key={key} type="button" onClick={onTab && (() => onTab(key))} disabled={!onTab} className={styles.tab} aria-label={accessibleName}>{content}</button>;
        })}
        {!en && current}
      </nav>
      <span className={styles.homeIndicator} aria-hidden="true" />
    </div>
  );
}

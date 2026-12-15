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
  cartHref?: string;
  homeHref?: string;
  onTab?: (tab: (typeof tabs)[number]["key"]) => void;
};

export function HomeNav({ cartCount, cartHref, homeHref, onTab }: HomeNavProps) {
  return (
    <div className={styles.navFade} lang="ar">
      <nav className={styles.nav} aria-label="التنقل الرئيسي" dir="ltr">
        {tabs.map(({ key, label }) => {
          const accessibleName = key === "cart" && cartCount > 0 ? `${label} (${cartCount})` : label;
          const content = <>
            <span className={styles.tabIcon}>
              <HomeGlyph name={key} />
              {key === "cart" && cartCount > 0 && <span className={styles.badge} aria-hidden="true">{cartCount}</span>}
            </span>
            <span dir="rtl">{label}</span>
          </>;
          return key === "cart" && cartHref ? <Link key={key} href={cartHref} className={styles.tab} aria-label={accessibleName}>{content}</Link> :
            <button key={key} type="button" onClick={onTab && (() => onTab(key))} disabled={!onTab} className={styles.tab} aria-label={accessibleName}>{content}</button>;
        })}
        {homeHref ? <Link href={homeHref} className={styles.currentTab} dir="rtl"><HomeGlyph name="home" />الرئيسية</Link> : <span aria-current="page" className={styles.currentTab} dir="rtl"><HomeGlyph name="home" />الرئيسية</span>}
      </nav>
      <span className={styles.homeIndicator} aria-hidden="true" />
    </div>
  );
}

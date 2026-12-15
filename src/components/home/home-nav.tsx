import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const tabs = [
  { key: "account", label: "حسابي" },
  { key: "orders", label: "الطلبات" },
  { key: "cart", label: "السلة" },
] as const;

type HomeNavProps = {
  cartCount: number;
  onTab?: (tab: (typeof tabs)[number]["key"]) => void;
};

export function HomeNav({ cartCount, onTab }: HomeNavProps) {
  return (
    <div className={styles.navFade} lang="ar">
      <nav className={styles.nav} aria-label="التنقل الرئيسي" dir="ltr">
        {tabs.map(({ key, label }) => (
          <button key={key} type="button" onClick={onTab && (() => onTab(key))} disabled={!onTab} className={styles.tab} aria-label={key === "cart" && cartCount > 0 ? `${label} (${cartCount})` : label}>
            <span className={styles.tabIcon}>
              <HomeGlyph name={key} />
              {key === "cart" && cartCount > 0 && <span className={styles.badge} aria-hidden="true">{cartCount}</span>}
            </span>
            <span dir="rtl">{label}</span>
          </button>
        ))}
        <span aria-current="page" className={styles.currentTab} dir="rtl"><HomeGlyph name="home" />الرئيسية</span>
      </nav>
      <span className={styles.homeIndicator} aria-hidden="true" />
    </div>
  );
}

import Link from "next/link";
import Image from "next/image";
import { HomeGlyph } from "../home/home-glyph";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { AccountGlyph, type AccountGlyphName } from "./account-glyph";
import styles from "./account.module.css";

const stats: ReadonlyArray<readonly [AccountGlyphName, string, string]> = [
  ["orders", "Sample orders", "/en/orders"],
  ["pin", "Addresses", "/en/account/addresses"],
  ["heart", "Favorites", "/en/account/favorites"],
];
const menu: ReadonlyArray<readonly [AccountGlyphName, string, string, string | undefined]> = [
  ["bag", "Orders", "Browse sample orders", "/en/orders"],
  ["pin", "Addresses", "Browse address examples", "/en/account/addresses"],
  ["card", "Payment methods", "Preview sample cards and wallet", "/en/account/payment-methods"],
  ["ticket", "Offers & coupons", "Browse available offers", "/en/cart/coupons?from=account"],
  ["bellOutline", "Notifications", "Browse sample notifications", "/en/notifications?from=account"],
  ["settings", "Settings", "Language preview and demo settings", "/en/account/settings"],
  ["headset", "Help & support", "Help using the demo", "/en/account/help"],
];

export function AccountScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <main className={styles.scroll} tabIndex={0}>
        <header className={styles.hero}>
          <Image src="/bloombite/search/napoli.jpg" alt="" fill priority sizes="390px" />
          <span className={styles.overlay} aria-hidden="true" />
          <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
          <Link className={styles.bell} href="/en/notifications?from=account" aria-label="Notifications"><AccountGlyph name="bell" /></Link>
        </header>
        <div className={styles.avatar} aria-hidden="true">B</div>
        <div className={styles.content}>
          <div className={styles.identity}>
            <div><h1>Demo account</h1><p>Explore example account screens.</p></div>
          </div>
          <section className={styles.stats} aria-label="Account shortcuts">
            {stats.map(([icon, label, href]) => <Link href={href} className={styles.stat} key={label}><AccountGlyph name={icon} /><span>{label}</span></Link>)}
          </section>
          <nav className={styles.menu} aria-label="Account menu">
            {menu.map(([icon, label, detail, href]) => {
              const item = <><span className={styles.icon}><AccountGlyph name={icon} /></span><span className={styles.copy}><strong>{label}</strong><small>{detail}</small></span><AccountGlyph name="chevron" /></>;
              return href ? <Link className={styles.item} href={href} key={label}>{item}</Link> : <button className={styles.item} type="button" key={label} disabled>{item}</button>;
            })}
          </nav>
        </div>
      </main>
      <div className={styles.nav}><CartAwareHomeNav locale="en" active="account" homeHref="/en" cartHref="/en/cart" ordersHref="/en/orders" /></div>
    </div>
  );
}

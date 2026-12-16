import Link from "next/link";
import Image from "next/image";
import { HomeGlyph } from "../home/home-glyph";
import { HomeNav } from "../home/home-nav";
import home from "../home/home.module.css";
import { AccountGlyph, type AccountGlyphName } from "./account-glyph";
import styles from "./account.module.css";

const stats: ReadonlyArray<readonly [AccountGlyphName, string, string, string]> = [
  ["orders", "36", "Total orders", "/en/orders"],
  ["pin", "5", "Saved addresses", "/en/account/addresses"],
  ["heart", "28", "Favorites", "/en/account/favorites"],
];
const menu: ReadonlyArray<readonly [AccountGlyphName, string, string, string | undefined]> = [
  ["bag", "My orders", "Track and manage your orders", "/en/orders"],
  ["pin", "Addresses", "Manage delivery addresses", "/en/account/addresses"],
  ["card", "Payment methods", "Cards & digital wallets", "/en/account/payment-methods"],
  ["ticket", "Offers & coupons", "Discover the latest offers", "/en/cart/coupons"],
  ["bellOutline", "Notifications", "Browse sample notifications", "/en/notifications?from=account"],
  ["settings", "Settings", "Language, appearance, more", "/en/account/settings"],
  ["headset", "Help & support", "We're here to help", "/en/account/help"],
];

export function AccountScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <main className={styles.scroll} tabIndex={0}>
        <header className={styles.hero}>
          <Image src="/bloombite/search/napoli.jpg" alt="" fill priority sizes="390px" />
          <span className={styles.overlay} aria-hidden="true" />
          <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
          <button className={styles.edit} type="button" disabled aria-label="Edit profile"><AccountGlyph name="edit" /></button>
          <Link className={styles.bell} href="/en/notifications?from=account" aria-label="Notifications"><AccountGlyph name="bell" /></Link>
        </header>
        <div className={styles.avatar} aria-hidden="true">Z</div>
        <div className={styles.content}>
          <div className={styles.identity}>
            <div><h1>Zeinab Almudalal</h1><p>zeinab@almudalal.com</p></div>
            <button type="button" disabled aria-label="Open profile details"><AccountGlyph name="chevron" /></button>
          </div>
          <section className={styles.stats} aria-label="Profile summary">
            {stats.map(([icon, value, label, href]) => <Link href={href} className={styles.stat} key={label}><AccountGlyph name={icon} /><strong>{value}</strong><span>{label}</span></Link>)}
          </section>
          <nav className={styles.menu} aria-label="Account menu">
            {menu.map(([icon, label, detail, href]) => {
              const item = <><span className={styles.icon}><AccountGlyph name={icon} /></span><span className={styles.copy}><strong>{label}</strong><small>{detail}</small></span><AccountGlyph name="chevron" /></>;
              return href ? <Link className={styles.item} href={href} key={label}>{item}</Link> : <button className={styles.item} type="button" key={label} disabled>{item}</button>;
            })}
          </nav>
        </div>
      </main>
      <div className={home.navFade}><HomeNav locale="en" active="account" homeHref="/en" cartHref="/en/cart" ordersHref="/en/orders" cartCount={2} /><span className={home.homeIndicator} aria-hidden="true" /></div>
    </div>
  );
}

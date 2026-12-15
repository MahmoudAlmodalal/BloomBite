import Image from "next/image";
import Link from "next/link";
import { DarkOrderStatusBar } from "../orders/dark-order-details";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkAccountShell, FixtureField, accountRoot } from "./dark-account-shell";
import shell from "./dark-account-shell.module.css";
import { DarkProfileGlyph as Glyph } from "./dark-profile-glyph";
import styles from "./dark-profile.module.css";

const stats = [["orders","36","Total orders",null],["location","5","Saved addresses","addresses"],["heart","28","Favorites","favorites"]] as const;
const menu = [
  ["bag","My orders","Track and manage your orders","/en/dark/orders"],
  ["pin","Addresses","Manage delivery addresses","addresses"],
  ["card","Payment methods","Cards & digital wallets","payment-methods"],
  ["ticket","Offers & coupons","Discover the latest offers","coupons"],
  ["outlineBell","Notifications","Manage order and offer alerts","/en/dark/notifications"],
  ["settings","Settings","Language, appearance, more","settings"],
  ["headset","Help & support","We're here to help","help"],
] as const;
const fullName = "Zeinab Almudalal";
const email = "zeinab@almudalal.com";

export function DarkProfile({ enabled = [] }: { enabled?: readonly string[] }) {
  function href(path: string | null) { return path?.startsWith("/") ? path : path && enabled.includes(path) ? `${accountRoot}/${path}` : undefined; }
  return <div className={styles.screen} data-theme="dark" lang="en" dir="ltr">
    <main className={styles.scroll} tabIndex={0}>
      <header className={styles.hero}><Image src="/bloombite/search/napoli.jpg" alt="" fill priority sizes="390px"/><div className={styles.overlay}/><DarkOrderStatusBar/>
        <Link href={`${accountRoot}/edit`} className={styles.edit} aria-label="Edit profile"><Glyph name="edit"/></Link>
        <Link href="/en/dark/notifications" className={styles.bell} aria-label="Notifications"><Glyph name="bell"/></Link>
      </header>
      <div className={styles.content}><span className={styles.avatar} aria-hidden="true">Z</span><div className={styles.identity}><div><h1>{fullName}</h1><p>{email}</p></div><Glyph name="indicator"/></div>
        <section className={styles.stats} aria-label="Profile summary">{stats.map(([icon,amount,label,path])=>{const body=<><Glyph name={icon}/><strong>{amount}</strong><span>{label}</span></>;const link=href(path);return link?<Link href={link} className={styles.stat} key={label}>{body}</Link>:<div className={styles.stat} key={label}>{body}</div>;})}</section>
        <nav className={styles.menu} aria-label="Account menu">{menu.map(([icon,title,description,path])=>{ const body=<><span className={styles.icon}><Glyph name={icon}/></span><span className={styles.label}><strong>{title}</strong><small>{description}</small></span><span className={styles.trailing}><Glyph name="chevron"/></span></>;const link=href(path);return link?<Link className={styles.row} key={title} href={link}>{body}</Link>:<button disabled className={styles.row} key={title}>{body}</button>;})}</nav>
      </div>
    </main>
    <div className={styles.nav}><CartAwareHomeNav active="account" theme="dark" locale="en" homeHref="/en/dark" cartHref="/en/dark/cart" ordersHref="/en/dark/orders"/></div>
  </div>;
}

export function DarkEditProfile() {
  return <DarkAccountShell title="Edit profile" variant="edit-profile" footer={<button className={shell.primary} type="button" disabled>Save changes</button>}>
    <div className={styles.editForm}><div className={styles.photo} aria-hidden="true">Z<span><Glyph name="camera"/></span></div><button className={styles.changePhoto} type="button" disabled>Change photo</button>
      <FixtureField label="Full name" value={fullName}/><FixtureField label="Email" value={email} dim/><FixtureField label="Phone number" value="+970 59 123 4567" dim/><FixtureField label="Date of birth (optional)" value="Day / Month / Year" dim/>
    </div>
  </DarkAccountShell>;
}

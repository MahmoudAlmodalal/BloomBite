import Image from "next/image";
import Link from "next/link";
import { DarkOrderStatusBar } from "../orders/dark-order-details";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { accountRoot, arAccountRoot } from "./dark-account-shell";
import { DarkProfileGlyph } from "./dark-profile-glyph";
import { DarkArProfileGlyph } from "./dark-ar-profile-glyph";
import styles from "./dark-profile.module.css";

const stats = [["orders","Sample orders","/en/dark/orders"],["location","Addresses","addresses"],["heart","Favorites","favorites"]] as const;
const menu = [
  ["bag","Orders","Browse sample orders","/en/dark/orders"],
  ["pin","Addresses","Browse address examples","addresses"],
  ["card","Payment methods","Preview sample cards and wallet","payment-methods"],
  ["ticket","Offers & coupons","Browse available offers","coupons"],
  ["outlineBell","Notifications","Browse sample notifications","/en/dark/notifications?from=account"],
  ["settings","Settings","Language preview and demo settings","settings"],
  ["headset","Help & support","Help using the demo","help"],
] as const;
const arStats = [["orders", "طلبات تجريبية", "/ar/dark/orders"], ["location", "العناوين", "addresses"], ["heart", "المفضلة", "favorites"]] as const;
const arMenu = [["bag", "الطلبات", "تصفّح طلبات تجريبية", "/ar/dark/orders"], ["pin", "العناوين", "تصفّح أمثلة على العناوين", "addresses"], ["card", "طرق الدفع", "معاينة البطاقات والمحفظة", "payment-methods"], ["ticket", "العروض والكوبونات", "تصفّح العروض المتاحة", "coupons"], ["outlineBell", "الإشعارات", "تصفّح أمثلة على الإشعارات", "/ar/dark/notifications?from=account"], ["settings", "الإعدادات", "معاينة اللغة والإعدادات", "settings"], ["headset", "المساعدة والدعم", "مساعدة في استخدام النسخة التجريبية", "help"]] as const;

export function DarkProfile({ enabled = [], locale = "en" }: { enabled?: readonly string[]; locale?: "ar" | "en" }) {
  const ar = locale === "ar";
  const root = ar ? arAccountRoot : accountRoot;
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArProfileGlyph : DarkProfileGlyph;
  function href(path: string | null) { return path?.startsWith("/") ? path : path && enabled.includes(path) ? `${root}/${path}` : undefined; }
  return <div className={styles.screen} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}>
    <main className={styles.scroll} tabIndex={0}>
      <header className={styles.hero}><Image src="/bloombite/search/napoli.jpg" alt="" fill priority sizes="390px"/><div className={styles.overlay}/><DarkOrderStatusBar/>
        <Link href={`${root}/edit`} className={styles.edit} aria-label={ar ? "معاينة الملف الشخصي" : "Profile preview"}><Glyph name="edit"/></Link>
        <Link href={`${home}/notifications?from=account`} className={styles.bell} aria-label={ar ? "الإشعارات" : "Notifications"}><Glyph name="bell"/></Link>
      </header>
      <div className={styles.content}><span className={styles.avatar} aria-hidden="true">{ar ? "ب" : "B"}</span><div className={styles.identity}><div><h1>{ar ? "حساب تجريبي" : "Demo account"}</h1><p>{ar ? "تصفّح أمثلة على شاشات الحساب." : "Explore example account screens."}</p></div></div>
        <section className={styles.stats} aria-label={ar ? "اختصارات الحساب" : "Account shortcuts"}>{(ar ? arStats : stats).map(([icon,label,path])=>{const body=<><Glyph name={icon}/><span>{label}</span></>;const link=href(path);return link?<Link href={link} className={styles.stat} key={label}>{body}</Link>:<div className={styles.stat} key={label}>{body}</div>;})}</section>
        <nav className={styles.menu} aria-label={ar ? "قائمة الحساب" : "Account menu"}>{(ar ? arMenu : menu).map(([icon,title,description,path])=>{ const body=<><span className={styles.icon}><Glyph name={icon}/></span><span className={styles.label}><strong>{title}</strong><small>{description}</small></span><span className={styles.trailing}><Glyph name="chevron"/></span></>;const link=href(path);return link?<Link className={styles.row} key={title} href={link}>{body}</Link>:<button disabled className={styles.row} key={title}>{body}</button>;})}</nav>
      </div>
    </main>
    <div className={styles.nav}><CartAwareHomeNav active="account" theme="dark" locale={locale} homeHref={home} cartHref={`${home}/cart`} ordersHref={`${home}/orders`}/></div>
  </div>;
}

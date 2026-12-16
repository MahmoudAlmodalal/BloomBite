import Image from "next/image";
import Link from "next/link";
import { DarkOrderStatusBar } from "../orders/dark-order-details";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkAccountShell, FixtureField, accountRoot, arAccountRoot } from "./dark-account-shell";
import shell from "./dark-account-shell.module.css";
import { DarkProfileGlyph } from "./dark-profile-glyph";
import { DarkArProfileGlyph } from "./dark-ar-profile-glyph";
import styles from "./dark-profile.module.css";

const stats = [["orders","36","Total orders",null],["location","5","Saved addresses","addresses"],["heart","28","Favorites","favorites"]] as const;
const menu = [
  ["bag","My orders","Track and manage your orders","/en/dark/orders"],
  ["pin","Addresses","Manage delivery addresses","addresses"],
  ["card","Payment methods","Cards & digital wallets","payment-methods"],
  ["ticket","Offers & coupons","Discover the latest offers","coupons"],
  ["outlineBell","Notifications","Browse sample notifications","/en/dark/notifications?from=account"],
  ["settings","Settings","Language, appearance, more","settings"],
  ["headset","Help & support","We're here to help","help"],
] as const;
const arStats = [["orders", "36", "إجمالي الطلبات", null], ["location", "5", "العناوين المحفوظة", "addresses"], ["heart", "28", "المفضلة", "favorites"]] as const;
const arMenu = [["bag", "طلباتي", "تتبع وإدارة طلباتك", "/ar/dark/orders"], ["pin", "العناوين", "إدارة عناوين التوصيل", "addresses"], ["card", "طرق الدفع", "البطاقات والمحافظ الرقمية", "payment-methods"], ["ticket", "العروض والكوبونات", "اكتشف أحدث العروض", "coupons"], ["outlineBell", "الإشعارات", "تصفّح أمثلة على الإشعارات", "/ar/dark/notifications?from=account"], ["settings", "الإعدادات", "اللغة، المظهر، المزيد", "settings"], ["headset", "المساعدة والدعم", "نحن هنا لمساعدتك", "help"]] as const;
const arFields = [["الاسم الكامل", "زينب المدلل"], ["البريد الإلكتروني", "zeinab@almudalal.com"], ["رقم الجوال", "+970 59 123 4567"], ["تاريخ الميلاد (اختياري)", "يوم / شهر / سنة"]] as const;
const fullName = "Zeinab Almudalal";
const email = "zeinab@almudalal.com";

export function DarkProfile({ enabled = [], locale = "en" }: { enabled?: readonly string[]; locale?: "ar" | "en" }) {
  const ar = locale === "ar";
  const root = ar ? arAccountRoot : accountRoot;
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArProfileGlyph : DarkProfileGlyph;
  function href(path: string | null) { return path?.startsWith("/") ? path : path && enabled.includes(path) ? `${root}/${path}` : undefined; }
  return <div className={styles.screen} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}>
    <main className={styles.scroll} tabIndex={0}>
      <header className={styles.hero}><Image src="/bloombite/search/napoli.jpg" alt="" fill priority sizes="390px"/><div className={styles.overlay}/><DarkOrderStatusBar/>
        <Link href={`${root}/edit`} className={styles.edit} aria-label={ar ? "تعديل الملف" : "Edit profile"}><Glyph name="edit"/></Link>
        <Link href={`${home}/notifications?from=account`} className={styles.bell} aria-label={ar ? "الإشعارات" : "Notifications"}><Glyph name="bell"/></Link>
      </header>
      <div className={styles.content}><span className={styles.avatar} aria-hidden="true">{ar ? "ز" : "Z"}</span><div className={styles.identity}><div><h1>{ar ? "زينب المدلل" : fullName}</h1><p>{email}</p></div><Glyph name="indicator"/></div>
        <section className={styles.stats} aria-label={ar ? "ملخص الحساب" : "Profile summary"}>{(ar ? arStats : stats).map(([icon,amount,label,path])=>{const body=<><Glyph name={icon}/><strong>{amount}</strong><span>{label}</span></>;const link=href(path);return link?<Link href={link} className={styles.stat} key={label}>{body}</Link>:<div className={styles.stat} key={label}>{body}</div>;})}</section>
        <nav className={styles.menu} aria-label={ar ? "قائمة الحساب" : "Account menu"}>{(ar ? arMenu : menu).map(([icon,title,description,path])=>{ const body=<><span className={styles.icon}><Glyph name={icon}/></span><span className={styles.label}><strong>{title}</strong><small>{description}</small></span><span className={styles.trailing}><Glyph name="chevron"/></span></>;const link=href(path);return link?<Link className={styles.row} key={title} href={link}>{body}</Link>:<button disabled className={styles.row} key={title}>{body}</button>;})}</nav>
      </div>
    </main>
    <div className={styles.nav}><CartAwareHomeNav active="account" theme="dark" locale={locale} homeHref={home} cartHref={`${home}/cart`} ordersHref={`${home}/orders`}/></div>
  </div>;
}

export function DarkEditProfile({ locale = "en" }: { locale?: "ar" | "en" } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArProfileGlyph : DarkProfileGlyph;
  return <DarkAccountShell title={ar ? "تعديل الملف" : "Edit profile"} locale={locale} variant="edit-profile" footer={<button className={shell.primary} type="button" disabled>{ar ? "حفظ التغييرات" : "Save changes"}</button>}>
    <div className={styles.editForm}><div className={styles.photo} aria-hidden="true">{ar ? "ز" : "Z"}<span><Glyph name="camera"/></span></div><button className={styles.changePhoto} type="button" disabled>{ar ? "تغيير الصورة" : "Change photo"}</button>
      {ar ? arFields.map(([label,value],i) => <FixtureField key={label} label={label} value={value} dim={i > 0} />) : <><FixtureField label="Full name" value={fullName}/><FixtureField label="Email" value={email} dim/><FixtureField label="Phone number" value="+970 59 123 4567" dim/><FixtureField label="Date of birth (optional)" value="Day / Month / Year" dim/></>}
    </div>
  </DarkAccountShell>;
}

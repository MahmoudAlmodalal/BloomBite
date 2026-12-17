import { Suspense } from "react";
import { DemoAccountBack, DemoAccountPage, type AccountLocale, type AccountTheme } from "./demo-account-page";
import { CopyDemoCode } from "./copy-demo-code";
import page from "./demo-account-page.module.css";
import styles from "./demo-coupons.module.css";

const examples = [
  { code: "BLOOM15", en: "First-order example", ar: "مثال على خصم أول طلب" },
  { code: "FREEDEL", en: "Delivery example", ar: "مثال على عرض التوصيل" },
  { code: "PIZZA30", en: "Pizza offer example", ar: "مثال على عرض البيتزا" },
] as const;

type Query = Promise<{ from?: string | string[] }>;

export function DemoCoupons({ locale, theme, searchParams }: { locale: AccountLocale; theme: AccountTheme; searchParams: Query }) {
  const ar = locale === "ar";
  const root = theme === "dark" ? `/${locale}/dark` : ar ? "" : "/en";
  const cart = `${root}/cart`;
  const account = !ar || theme === "dark" ? `${root}/account` : cart;
  const fallback = theme === "dark" ? account : cart;
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "كوبونات تجريبية" : "Sample coupons"} back={fallback}
    backOverride={<Suspense fallback={<DemoAccountBack href={fallback} locale={locale} />}><CouponBack searchParams={searchParams} locale={locale} cart={cart} account={account} fallback={fallback} /></Suspense>} view="demo-coupons">
    <div className={page.notice}><strong>{ar ? "أكواد للعرض فقط" : "Examples only"}</strong>{ar ? "يمكنك نسخ الأكواد، لكن لا يمكن استخدامها أو تغيير إجمالي السلة بها." : "You can copy these codes, but they can’t be redeemed and won’t change your cart total."}</div>
    <ul className={styles.grid}>{examples.map(example => <li className={page.panel} key={example.code}>
      <h2>{example[locale]}</h2>
      <CopyDemoCode code={example.code} locale={locale} />
    </li>)}</ul>
  </DemoAccountPage>;
}

async function CouponBack({ searchParams, locale, cart, account, fallback }: { searchParams: Query; locale: AccountLocale; cart: string; account: string; fallback: string }) {
  const { from } = await searchParams;
  return <DemoAccountBack locale={locale} href={from === "cart" ? cart : from === "account" ? account : fallback} />;
}

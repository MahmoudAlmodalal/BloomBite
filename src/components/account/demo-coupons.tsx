import { Suspense } from "react";
import { DemoAccountBack, DemoAccountPage, type AccountLocale, type AccountTheme } from "./demo-account-page";
import { LiveCoupons } from "./live-coupons";

type Query = Promise<{ from?: string | string[] }>;

export function DemoCoupons({ locale, theme, searchParams }: { locale: AccountLocale; theme: AccountTheme; searchParams: Query }) {
  const ar = locale === "ar";
  const root = theme === "dark" ? `/${locale}/dark` : ar ? "" : "/en";
  const cart = `${root}/cart`;
  const account = !ar || theme === "dark" ? `${root}/account` : cart;
  const fallback = theme === "dark" ? account : cart;
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "العروض والكوبونات" : "Offers & coupons"} back={fallback}
    backOverride={<Suspense fallback={<DemoAccountBack href={fallback} locale={locale} />}><CouponBack searchParams={searchParams} locale={locale} cart={cart} account={account} fallback={fallback} /></Suspense>} view="demo-coupons">
    <LiveCoupons locale={locale} />
  </DemoAccountPage>;
}

async function CouponBack({ searchParams, locale, cart, account, fallback }: { searchParams: Query; locale: AccountLocale; cart: string; account: string; fallback: string }) {
  const { from } = await searchParams;
  return <DemoAccountBack locale={locale} href={from === "cart" ? cart : from === "account" ? account : fallback} />;
}

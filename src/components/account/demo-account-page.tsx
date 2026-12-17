import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./demo-account-page.module.css";

export type AccountLocale = "en" | "ar";
export type AccountTheme = "light" | "dark";
export function demoAccountRoot(locale: AccountLocale, theme: AccountTheme) {
  return locale === "ar" ? "/ar/dark/account" : theme === "dark" ? "/en/dark/account" : "/en/account";
}

export function DemoAccountBack({ href, locale }: { href: string; locale: AccountLocale }) {
  return <Link className={styles.back} href={href} aria-label={locale === "ar" ? "رجوع" : "Back"}>
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="m14 6-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </Link>;
}

export function DemoAccountPage({ locale, theme, title, back, backOverride, view, children }: {
  locale: AccountLocale; theme: AccountTheme; title: string; back: string; backOverride?: ReactNode; view: string; children: ReactNode;
}) {
  const ar = locale === "ar";
  return <main className={styles.page} data-view={view} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme={theme}>
    <div className={styles.frame}>
      <header className={styles.header}>
        {backOverride ?? <DemoAccountBack href={back} locale={locale} />}
        <h1>{title}</h1>
      </header>
      {children}
    </div>
  </main>;
}

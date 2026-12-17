import Link from "next/link";
import { DemoAccountPage, demoAccountRoot, type AccountLocale, type AccountTheme } from "./demo-account-page";
import styles from "./demo-account-page.module.css";

export function DemoLanguage({ locale = "en", theme = "dark" }: { locale?: AccountLocale; theme?: AccountTheme } = {}) {
  const ar = locale === "ar";
  const back = `${demoAccountRoot(locale, theme)}/settings`;
  const options = [
    { locale: "en", mark: "EN", name: "English", detail: ar ? "من اليسار لليمين" : "Left-to-right" },
    { locale: "ar", mark: "ع", name: "العربية", detail: theme === "light" ? "Right-to-left · Dark theme only" : ar ? "من اليمين لليسار" : "Right-to-left" },
  ] as const;
  return <DemoAccountPage locale={locale} theme={theme} title={ar ? "اللغة" : "Language"} back={back} view="demo-language">
    <div className={styles.notice}><strong>{ar ? "لغة المعاينة" : "Preview language"}</strong>{ar ? "اختيار لغة أخرى يفتح نسختها التجريبية فورًا. لا يتم حفظ إعدادات الحساب، ولكل نسخة سلة تجريبية منفصلة." : "Choose a language to open that version of the demo. No account preference is saved, and each version has a separate demo cart."}</div>
    <ul className={styles.languages}>
      {options.map(option => {
        const active = option.locale === locale;
        const content = <><span className={styles.mark} aria-hidden="true">{option.mark}</span><div><strong lang={option.locale}>{option.name}</strong><small>{option.detail}</small></div></>;
        return <li key={option.locale}>{active ? <div className={styles.language} data-current>{content}<span className={styles.current}>{ar ? "الحالية" : "Current"}</span></div> : <Link className={styles.language} href={`${demoAccountRoot(option.locale, theme)}/settings/language`} hrefLang={option.locale}>{content}</Link>}</li>;
      })}
    </ul>
  </DemoAccountPage>;
}

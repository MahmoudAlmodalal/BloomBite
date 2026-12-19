import Link from "next/link";
import { appRoot } from "@/components/identity/api";
import styles from "@/components/identity/identity.module.css";
import { DestinationPicker } from "./destination-picker";

export function DestinationPage({ locale, theme }: { locale: "en" | "ar"; theme: "light" | "dark" }) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  return <main className={styles.page} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
    <div className={styles.card}>
      <header>
        <Link href={root || "/"}>BloomBite</Link>
        <Link href={root + "/account"}>{en ? "Account" : "حسابي"}</Link>
      </header>
      <h1>{en ? "Delivery address" : "عنوان التوصيل"}</h1>
      <DestinationPicker en={en} />
      <Link href={root || "/"}>{en ? "Browse restaurants" : "تصفح المطاعم"}</Link>
    </div>
  </main>;
}

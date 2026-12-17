import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkArOrderDetailGlyph } from "./dark-ar-order-detail-glyph";
import styles from "./dark-order-details.module.css";

type Locale = "ar" | "en";

export function DarkOrderStatusBar() { return <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal"/></div>; }
export function DarkOrderHeader({ title, back, subtitle, accessory, locale = "en", rtlBack }: { locale?: Locale; rtlBack?: ReactNode; title: string; back: string; subtitle?: string; accessory?: ReactNode }) {
  return <header className={styles.header}><DarkOrderStatusBar/><div className={styles.title} data-subtitle={!!subtitle}><h1>{title}</h1>{subtitle && <small>{subtitle}</small>}</div><Link className={styles.back} href={back} aria-label={locale === "ar" ? "رجوع" : "Back"}>{rtlBack ?? (locale === "ar" ? <DarkArOrderDetailGlyph name="back" /> : <DarkOrdersGlyph name="back"/>) }</Link>{accessory}</header>;
}

import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import cart from "../checkout/cart.module.css";
import styles from "./status.module.css";

export function StatusScreen({ variant, title, backHref, backIcon, visual, heading, description, children, footer, descriptionId, contentId, locale = "ar", theme = "light" }: {
  locale?: "ar" | "en";
  theme?: "light" | "dark";
  variant: "no-results" | "empty-cart" | "empty-orders" | "empty-favorites" | "payment-failed" | "order-cancelled" | "dark-ar-location" | "offline";
  title?: string;
  backHref?: string;
  backIcon?: ReactNode;
  visual: ReactNode;
  heading: ReactNode;
  description: string;
  children?: ReactNode;
  footer?: ReactNode;
  descriptionId?: string;
  contentId?: string;
}) {
  return <div className={styles.screen} lang={locale} dir={locale === "en" ? "ltr" : "rtl"} data-theme={theme} data-variant={variant}>
    <div className={styles.frame}>
      <span aria-hidden="true" className={styles.blob} />
      <header className={styles.header}>
        <div className={cart.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        {title && <h1>{title}</h1>}{backHref && <Link className={styles.back} href={backHref} aria-label={locale === "en" ? "Back" : "رجوع"}>{backIcon}</Link>}
      </header>
      <main id={contentId} className={styles.content} aria-describedby={descriptionId}>
        <div className={styles.illustration} aria-hidden="true">
          <div className={styles.ring}><div>{visual}</div></div>
          <span /><span /><span /><span />
        </div>
        {title ? <h2>{heading}</h2> : <h1>{heading}</h1>}
        <p id={descriptionId}>{description}</p>
        {children}
      </main>
      {footer && <footer className={styles.bottom}>{footer}</footer>}
    </div>
  </div>;
}

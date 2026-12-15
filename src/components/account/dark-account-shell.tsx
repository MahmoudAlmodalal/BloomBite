import type { ReactNode } from "react";
import { DarkOrderHeader } from "../orders/dark-order-details";
import styles from "./dark-account-shell.module.css";

export const accountRoot = "/en/dark/account";
export function DarkAccountShell({ title, back = accountRoot, variant, children, footer }: { title: string; back?: string; variant?: string; children: ReactNode; footer?: ReactNode }) {
  return <div className={styles.screen} data-theme="dark" lang="en" dir="ltr" data-variant={variant}>
    <div className={styles.blob} aria-hidden="true"/>
    <DarkOrderHeader title={title} back={back}/>
    <main className={styles.scroll} tabIndex={0}>{children}</main>
    {footer && <footer className={styles.footer}>{footer}</footer>}
  </div>;
}

export function FixtureField({ label, value, dim = false }: { label: string; value: string; dim?: boolean }) {
  return <label className={styles.field} data-dim={dim}><span>{label}</span><input value={value} readOnly /></label>;
}

export function FixtureSwitch({ label, checked }: { label: string; checked: boolean }) {
  return <span className={styles.switch} role="switch" aria-checked={checked} aria-disabled="true" aria-label={label}/>;
}

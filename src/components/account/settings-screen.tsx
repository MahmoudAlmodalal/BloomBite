import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { AccountGlyph, type AccountGlyphName } from "./account-glyph";
import styles from "./settings.module.css";

const groups = [
  ["Account", [["user", "Personal information"], ["settings", "Password & security"]]],
  ["Preferences", [["globe", "Language", "English"], ["moon", "Dark mode", "switch-off"]]],
  ["Notifications", [["bellOutline", "Order updates", "switch-on"], ["ticket", "Offers & discounts", "switch-on"], ["mail", "Email", "switch-off"]]],
  ["", [["logout", "Log out"], ["trash", "Delete account"]]],
] as const satisfies ReadonlyArray<readonly [string, ReadonlyArray<readonly [AccountGlyphName, string, string?]>]>;

export function SettingsScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Settings</h1>
        <Link className={styles.back} href="/en/account" aria-label="Back"><AccountGlyph name="chevron" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <p className={styles.note}>Settings preview. You can switch the preview language, but changes aren’t saved.</p>
        {groups.map(([title, rows], index) => (
          <section className={styles.group} aria-label={title || "Account actions"} key={title || index}>
            {title && <h2>{title}</h2>}
            <div className={styles.card}>
              {rows.map(([icon, label, value]) => {
                const content = <>
                  <span className={styles.icon}><AccountGlyph name={icon} /></span>
                  <strong>{label}</strong>
                  {value === "switch-on" || value === "switch-off" ? <span className={styles.switch} data-on={value === "switch-on"}><span /></span> : value ? <small>{value}<AccountGlyph name="chevron" /></small> : <AccountGlyph name="chevron" />}
                </>;
                return label === "Language" ? <Link className={styles.row} href="/en/account/settings/language" key={label}>{content}</Link> : <button className={styles.row} type="button" disabled key={label}>{content}</button>;
              })}
            </div>
          </section>
        ))}
        <p className={styles.version}>Version 1.0.0</p>
      </main>
    </div>
  );
}

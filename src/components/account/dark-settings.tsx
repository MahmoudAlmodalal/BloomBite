import Link from "next/link";
import type { ReactNode } from "react";
import { DarkAccountShell, FixtureSwitch, accountRoot } from "./dark-account-shell";
import shell from "./dark-account-shell.module.css";
import { DarkSettingsGlyph as Glyph, type DarkSettingsGlyphName } from "./dark-settings-glyph";
import styles from "./dark-settings.module.css";

const settingsHref = `${accountRoot}/settings`;
function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) { return <section className={styles.group}>{title ? <h2>{title}</h2> : <span aria-hidden="true"/>}<div className={styles.card}>{children}</div></section>; }
function SettingRow({ icon, label, href, tone, detail, checked }: { icon: DarkSettingsGlyphName; label: string; href?: string; tone?: "danger"; detail?: string; checked?: boolean }) {
  const body=<><span className={styles.icon}><Glyph name={icon}/></span><strong>{label}</strong>{typeof checked === "boolean" ? <FixtureSwitch label={label} checked={checked}/> : <span className={styles.tail}>{detail}<Glyph name={detail?"chevronSmall":"chevron"}/></span>}</>;
  return href ? <Link className={styles.row} data-tone={tone} href={href}>{body}</Link> : typeof checked === "boolean" ? <div className={styles.row}>{body}</div> : <button className={styles.row} data-tone={tone} type="button" disabled>{body}</button>;
}
export function DarkSettings() {
  return <DarkAccountShell title="Settings" variant="settings">
    <SettingsGroup title="Account"><SettingRow icon="person" label="Personal information"/><SettingRow icon="security" label="Password & security"/></SettingsGroup>
    <SettingsGroup title="Preferences"><SettingRow icon="globe" label="Language" detail="English" href={`${settingsHref}/language`}/><SettingRow icon="moon" label="Dark mode" checked={false}/></SettingsGroup>
    <SettingsGroup title="Notifications"><SettingRow icon="bell" label="Order updates" checked/><SettingRow icon="ticket" label="Offers & discounts" checked/><SettingRow icon="mail" label="Email" checked={false}/></SettingsGroup>
    <SettingsGroup><SettingRow icon="logOut" label="Log out" href="/en/dark/sign-in" tone="danger"/><SettingRow icon="trash" label="Delete account" tone="danger"/></SettingsGroup>
    <p className={styles.version}>Version 1.0.0</p>
  </DarkAccountShell>;
}
export function DarkLanguage() {
  return <DarkAccountShell title="Language" back={settingsHref} variant="language" footer={<Link className={shell.primary} href={settingsHref}>Apply</Link>}>
    <section className={styles.languageGroup}><h2>Choose app language</h2><p>The layout direction changes automatically with the language.</p>
      <div role="radiogroup" aria-label="App language">{[["ع","العربية","Arabic · right-to-left",false],["En","English","English · left-to-right",true]].map(([mark,label,detail,selected])=><label key={String(label)} className={styles.language} data-selected={selected}><span lang={selected?"en":"ar"}>{mark}</span><div><strong lang={selected?"en":"ar"}>{label}</strong><small>{detail}</small></div><input type="radio" name="language" aria-label={String(label)} checked={Boolean(selected)} readOnly disabled/></label>)}</div>
    </section>
  </DarkAccountShell>;
}

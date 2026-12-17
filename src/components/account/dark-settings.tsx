import Link from "next/link";
import type { ReactNode } from "react";
import { DarkAccountShell, FixtureSwitch, accountRoot, arAccountRoot } from "./dark-account-shell";
import { DarkSettingsGlyph, type DarkSettingsGlyphName } from "./dark-settings-glyph";
import { DarkArSettingsGlyph } from "./dark-ar-settings-glyph";
import styles from "./dark-settings.module.css";

const settingsHref = `${accountRoot}/settings`;
function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) { return <section className={styles.group}>{title ? <h2>{title}</h2> : <span aria-hidden="true"/>}<div className={styles.card}>{children}</div></section>; }
function SettingRow({ icon, label, href, tone, detail, checked, ar }: { ar?: boolean; icon: DarkSettingsGlyphName; label: string; href?: string; tone?: "danger"; detail?: string; checked?: boolean }) {
  const Glyph = ar ? DarkArSettingsGlyph : DarkSettingsGlyph;
  const body=<><span className={styles.icon}><Glyph name={icon}/></span><strong>{label}</strong>{typeof checked === "boolean" ? <FixtureSwitch label={label} checked={checked}/> : <span className={styles.tail}>{detail}<Glyph name={detail?"chevronSmall":"chevron"}/></span>}</>;
  return href ? <Link className={styles.row} data-tone={tone} href={href}>{body}</Link> : typeof checked === "boolean" ? <div className={styles.row}>{body}</div> : <button className={styles.row} data-tone={tone} type="button" disabled>{body}</button>;
}
export function DarkSettings({ locale = "en" }: { locale?: "ar" | "en" } = {}) {
  const ar = locale === "ar";
  return <DarkAccountShell title={ar ? "الإعدادات" : "Settings"} locale={locale} variant="settings">
    <p className={styles.note}>{ar ? "إعدادات للعرض فقط. يمكنك معاينة اللغة، ولا يتم حفظ أي تغييرات." : "Settings preview. You can switch the preview language, but changes aren’t saved."}</p>
    <SettingsGroup title={ar ? "الحساب" : "Account"}><SettingRow ar={ar} icon="person" label={ar ? "المعلومات الشخصية" : "Personal information"}/><SettingRow ar={ar} icon="security" label={ar ? "كلمة المرور والأمان" : "Password & security"}/></SettingsGroup>
    <SettingsGroup title={ar ? "التفضيلات" : "Preferences"}><SettingRow ar={ar} icon="globe" label={ar ? "اللغة" : "Language"} detail={ar ? "العربية" : "English"} href={`${ar ? `${arAccountRoot}/settings` : settingsHref}/language`}/><SettingRow ar={ar} icon="moon" label={ar ? "الوضع الداكن" : "Dark mode"} checked/></SettingsGroup>
    <SettingsGroup title={ar ? "الإشعارات" : "Notifications"}><SettingRow ar={ar} icon="bell" label={ar ? "تحديثات الطلبات" : "Order updates"} checked/><SettingRow ar={ar} icon="ticket" label={ar ? "العروض والخصومات" : "Offers & discounts"} checked/><SettingRow ar={ar} icon="mail" label={ar ? "البريد الإلكتروني" : "Email"} checked={false}/></SettingsGroup>
    <SettingsGroup><SettingRow ar={ar} icon="logOut" label={ar ? "تسجيل الخروج" : "Log out"} tone="danger"/><SettingRow ar={ar} icon="trash" label={ar ? "حذف الحساب" : "Delete account"} tone="danger"/></SettingsGroup>
    <p className={styles.version}>{ar ? "الإصدار 1.0.0" : "Version 1.0.0"}</p>
  </DarkAccountShell>;
}

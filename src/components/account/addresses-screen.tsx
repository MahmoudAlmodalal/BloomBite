import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { AccountGlyph } from "./account-glyph";
import styles from "./addresses.module.css";

const addresses = [
  { label: "Home", detail: "Al Rimal, Al Shuhada St., Building 12", note: "Floor 3 • Opposite Al Shifa Pharmacy", icon: "pin", selected: true },
  { label: "Work", selected: undefined, detail: "South Rimal, Al Amal Tower, Floor 7", note: "Office 703", icon: "bag" },
  { label: "Family home", selected: undefined, detail: "Tal Al Hawa, University St., Building 4", note: "Next to Al Huda Mosque", icon: "orders" },
] as const;

export function AddressesScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Saved addresses</h1>
        <Link className={styles.back} href="/en/account" aria-label="Back"><AccountGlyph name="chevron" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        {addresses.map(({ label, detail, note, icon, selected }) => (
          <article className={styles.card} data-selected={selected || undefined} key={label}>
            <span className={styles.radio} aria-hidden="true" />
            <div><h2>{label}{selected && <span className={styles.default}>Default</span>}</h2><p>{detail}</p><small>{note}</small></div>
            <span className={styles.icon}><AccountGlyph name={icon} /></span>
            <button className={styles.edit} type="button" disabled aria-label={`Edit ${label}`}><AccountGlyph name="edit" /></button>
          </article>
        ))}
        <Link className={styles.add} href="/en/account/addresses/add">Add new address<AccountGlyph name="orders" /></Link>
      </main>
      <footer className={styles.footer}><button className={styles.primary} type="button" disabled>Confirm address<AccountGlyph name="pin" /></button></footer>
    </div>
  );
}

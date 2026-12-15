import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { AccountGlyph, type AccountGlyphName } from "./account-glyph";
import styles from "./help.module.css";

const contacts: ReadonlyArray<readonly [AccountGlyphName, string, string, "red" | "green"]> = [
  ["headset", "Live chat", "Available 24/7", "red"],
  ["orders", "Call us", "8001234567", "green"],
  ["mail", "Message us", "Within 24 hours", "red"],
];
const faqs = ["My order is late, what should I do?", "How do I cancel an order?", "How do I get a refund?", "An item is missing from my order"] as const;

export function HelpScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Help & support</h1>
        <Link className={styles.back} href="/en/account" aria-label="Back"><AccountGlyph name="chevron" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <label className={styles.search}><AccountGlyph name="orders" /><input type="search" placeholder="Search your issue..." aria-label="Search your issue" /></label>
        <div className={styles.contacts}>
          {contacts.map(([icon, label, detail, tone]) => <button className={styles.contact} data-tone={tone} key={label} type="button" disabled><span><AccountGlyph name={icon} /></span><strong>{label}</strong><small>{detail}</small></button>)}
        </div>
        <h2>FAQs</h2>
        <div className={styles.faqs}>
          {faqs.map((question, index) => <details key={question} open={index === 0}><summary>{question}<AccountGlyph name="chevron" /></summary>{index === 0 && <p>You can follow your driver live from the tracking page, and if it is more than 15 minutes late we will compensate you.</p>}</details>)}
        </div>
        <button className={styles.report} type="button" disabled><span><AccountGlyph name="orders" /></span><span className={styles.reportCopy}><strong>Problem with a past order?</strong><small>Choose the order and tell us the problem</small></span><AccountGlyph name="chevron" /></button>
      </main>
    </div>
  );
}

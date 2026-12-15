import { DarkAccountShell, accountRoot } from "./dark-account-shell";
import { DarkSupportGlyph as Glyph } from "./dark-support-glyph";
import styles from "./dark-support.module.css";

export const darkHelpHref = `${accountRoot}/help`;
const contacts = [["chat","Live chat","Available 24/7"],["phone","Call us","8001234567"],["mail","Message us","Within 24 hours"]] as const;
const questions = ["My order is late, what should I do?","How do I cancel an order?","How do I get a refund?","An item is missing from my order"] as const;
export function DarkHelp() {
  return <DarkAccountShell title="Help & support" variant="help">
    <label className={styles.search}><Glyph name="search"/><input type="search" placeholder="Search your issue..." aria-label="Search your issue" readOnly/></label>
    <div className={styles.contacts}>{contacts.map(([icon,title,detail])=><button disabled key={title} data-kind={icon}><span><Glyph name={icon}/></span><strong>{title}</strong><small>{detail}</small></button>)}</div>
    <section className={styles.helpFAQs}><h2>FAQs</h2><div className={styles.faqs}>{questions.map((title,i)=>i===0?<details key={title} open><summary>{title}<Glyph name="down"/></summary><p>You can follow your driver live from the tracking page, and if it&apos;s more than 15 minutes late we&apos;ll compensate you with a coupon.</p></details>:<button type="button" disabled key={title}>{title}<Glyph name="down"/></button>)}</div></section>
    <button type="button" className={styles.report} disabled><span className={styles.reportIcon}><Glyph name="receipt"/></span><span className={styles.reportText}><strong>Problem with a past order?</strong><small>Choose the order and tell us the problem</small></span><Glyph name="chevron"/></button>
  </DarkAccountShell>;
}

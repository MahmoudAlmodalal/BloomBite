import { DarkAccountShell, accountRoot } from "./dark-account-shell";
import { DarkSupportGlyph } from "./dark-support-glyph";
import { DarkArHelpGlyph } from "./dark-ar-help-glyph";
import styles from "./dark-support.module.css";

export const darkHelpHref = `${accountRoot}/help`;
const contacts = [["chat","Live chat","Available 24/7"],["phone","Call us","8001234567"],["mail","Message us","Within 24 hours"]] as const;
const questions = ["My order is late, what should I do?","How do I cancel an order?","How do I get a refund?","An item is missing from my order"] as const;
const arContacts = [["chat", "محادثة مباشرة", "متاح 24/7"], ["phone", "اتصل بنا", "8001234567"], ["mail", "راسلنا", "خلال 24 ساعة"]] as const;
const arQuestions = ["طلبي تأخر، شو أعمل؟", "كيف ألغي الطلب؟", "كيف أسترد فلوسي؟", "في صنف ناقص من طلبي"] as const;
export function DarkHelp({ locale = "en" }: { locale?: "ar" | "en" } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArHelpGlyph : DarkSupportGlyph;
  return <DarkAccountShell title={ar ? "المساعدة والدعم" : "Help & support"} locale={locale} variant="help">
    <label className={styles.search}><Glyph name="search"/><input type="search" placeholder={ar ? "ابحث عن مشكلتك..." : "Search your issue..."} aria-label={ar ? "ابحث عن مشكلتك..." : "Search your issue"} readOnly/></label>
    <div className={styles.contacts}>{(ar ? arContacts : contacts).map(([icon,title,detail])=><button disabled key={title} data-kind={icon}><span><Glyph name={icon}/></span><strong>{title}</strong><small>{detail}</small></button>)}</div>
    <section className={styles.helpFAQs}><h2>{ar ? "الأسئلة الشائعة" : "FAQs"}</h2><div className={styles.faqs}>{(ar ? arQuestions : questions).map((title,i)=>i===0?<details key={title} open><summary>{title}<Glyph name="down"/></summary><p>{ar ? "تقدر تتابع المندوب مباشرة من صفحة التتبع، وإذا تأخر أكثر من 15 دقيقة عن الوقت المتوقع رح نعوضك بكوبون خصم." : "You can follow your driver live from the tracking page, and if it's more than 15 minutes late we'll compensate you with a coupon."}</p></details>:<button type="button" disabled key={title}>{title}<Glyph name="down"/></button>)}</div></section>
    <button type="button" className={styles.report} disabled><span className={styles.reportIcon}><Glyph name="receipt"/></span><span className={styles.reportText}><strong>{ar ? "مشكلة في طلب سابق؟" : "Problem with a past order?"}</strong><small>{ar ? "اختر الطلب واكتب لنا المشكلة" : "Choose the order and tell us the problem"}</small></span><Glyph name="chevron"/></button>
  </DarkAccountShell>;
}

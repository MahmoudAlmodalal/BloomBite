import Link from "next/link";
import { DarkAccountShell, FixtureField, FixtureSwitch, accountRoot, arAccountRoot } from "./dark-account-shell";
import shell from "./dark-account-shell.module.css";
import { DarkPaymentGlyph } from "./dark-payment-glyph";
import { DarkArPaymentGlyph } from "./dark-ar-payment-glyph";
import styles from "./dark-payment-methods.module.css";

type Locale = "ar" | "en";
export const arDarkPaymentsHref = `${arAccountRoot}/payment-methods`;
export const darkPaymentsHref = `${accountRoot}/payment-methods`;
const cardPreview = "4821  ••••  ••••  1290";
const methods = [
  ["Visa •••• 4821","Expires 08/28","visa",true],
  ["Mastercard •••• 7710","Expires 11/27","mastercard",false],
  ["Apple Pay","Fast & secure payment","apple",false],
  ["Cash on delivery","Pay the driver in cash","cash",false],
] as const;
const arMethods = [["Visa •••• 4821", "تنتهي 08/28", "visa", true], ["Mastercard •••• 7710", "تنتهي 11/27", "mastercard", false], ["Apple Pay", "دفع سريع وآمن", "apple", false], ["الدفع عند الاستلام", "ادفع نقدًا للمندوب", "cash", false]] as const;
function MethodRow({ method, ar }: { method: (typeof methods)[number] | (typeof arMethods)[number]; ar: boolean }) {
  const Glyph = ar ? DarkArPaymentGlyph : DarkPaymentGlyph;
  const [title,label,kind,selected]=method;
  return <div className={styles.method} data-selected={selected}><span className={styles.radio} aria-hidden="true"/><div><h3><bdi>{title}</bdi>{selected && <span>{ar ? "الافتراضية" : "Default"}</span>}</h3><p>{label}</p></div><span className={styles.mark} data-kind={kind} aria-hidden="true">{kind==="visa"?"VISA":kind==="apple"?"Pay":kind==="cash"?<Glyph name="cash"/>:<><i/><i/></>}</span></div>;
}
export function DarkPaymentMethods({ locale = "en", back }: { locale?: Locale; back?: string } = {}) {
  const ar = locale === "ar";
  const root = ar ? arDarkPaymentsHref : darkPaymentsHref;
  const rows = ar ? arMethods : methods;
  const Glyph = ar ? DarkArPaymentGlyph : DarkPaymentGlyph;
  return <DarkAccountShell title={ar ? "طرق الدفع" : "Payment methods"} locale={locale} back={back} rtlBack={ar ? <DarkArPaymentGlyph name="methodsBack" /> : undefined} variant="payment-methods">
    <section className={styles.wallet}><div><h2>{ar ? "رصيد المحفظة" : "Wallet balance"}</h2><bdi dir="ltr">{ar && <small>₪</small>}45.00{!ar && <small>₪</small>}</bdi></div><button type="button" disabled>{ar ? "شحن" : "Top up"}<Glyph name="plus"/></button></section>
    <section className={styles.methods}><h2>{ar ? "بطاقاتي" : "My cards"}</h2>{rows.slice(0,2).map(method=><MethodRow key={method[0]} method={method} ar={ar}/>)}<Link className={styles.add} href={`${root}/add`}>{ar ? "إضافة بطاقة جديدة" : "Add new card"}<Glyph name="add"/></Link></section>
    <section className={styles.methods}><h2>{ar ? "طرق أخرى" : "Other methods"}</h2>{rows.slice(2).map(method=><MethodRow key={method[0]} method={method} ar={ar}/>)}</section>
  </DarkAccountShell>;
}
export function DarkAddCard({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  return <DarkAccountShell title={ar ? "إضافة بطاقة" : "Add card"} locale={locale} back={ar ? arDarkPaymentsHref : darkPaymentsHref} rtlBack={ar ? <DarkArPaymentGlyph name="addBack" /> : undefined} variant="add-card" footer={<button className={shell.primary} type="button" disabled>{ar ? "حفظ البطاقة" : "Save card"}</button>}>
    <div className={styles.form} aria-describedby="demo-card-note">
      <p className="sr-only" id="demo-card-note">{ar ? "عرض تجريبي بقيم مخفية. لا يمكن إدخال أو حفظ أي بيانات بطاقة." : "Static demo with masked values. No card data can be entered or saved."}</p>
      <div className={styles.preview} aria-hidden="true" dir="ltr"><span className={styles.pattern}/><b>VISA</b><span className={styles.chip}/><p>{cardPreview}</p><small>08/28</small><small>ZEINAB ALMUDALAL</small></div>
      <FixtureField label={ar ? "رقم البطاقة" : "Card number"} direction={ar ? "ltr" : undefined} value={cardPreview}/><FixtureField label={ar ? "الاسم على البطاقة" : "Name on card"} direction={ar ? "ltr" : undefined} value="ZEINAB ALMUDALAL" dim/>
      <div className={styles.pair}><FixtureField label={ar ? "تاريخ الانتهاء" : "Expiry date"} direction={ar ? "ltr" : undefined} value="08/28" dim/><FixtureField label={ar ? "CVV" : "CVV"} direction={ar ? "ltr" : undefined} value="•••" dim/></div>
      <div className={styles.save}><span>{ar ? "احفظ البطاقة للطلبات القادمة" : "Save card for future orders"}</span><FixtureSwitch label={ar ? "احفظ البطاقة للطلبات القادمة" : "Save card for future orders"} checked/></div>
      <p className={styles.secure}>{ar ? "🔒 بياناتك مشفّرة ولا نحفظ رمز CVV" : "🔒 Your data is encrypted and we never store your CVV"}</p>
    </div>
  </DarkAccountShell>;
}

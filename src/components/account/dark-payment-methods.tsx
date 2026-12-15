import Link from "next/link";
import { DarkAccountShell, FixtureField, FixtureSwitch, accountRoot } from "./dark-account-shell";
import shell from "./dark-account-shell.module.css";
import { DarkPaymentGlyph as Glyph } from "./dark-payment-glyph";
import styles from "./dark-payment-methods.module.css";

export const darkPaymentsHref = `${accountRoot}/payment-methods`;
const cardPreview = "4821  ••••  ••••  1290";
const methods = [
  ["Visa •••• 4821","Expires 08/28","visa",true],
  ["Mastercard •••• 7710","Expires 11/27","mastercard",false],
  ["Apple Pay","Fast & secure payment","apple",false],
  ["Cash on delivery","Pay the driver in cash","cash",false],
] as const;
function MethodRow({ method }: { method: (typeof methods)[number] }) {
  const [title,label,kind,selected]=method;
  return <div className={styles.method} data-selected={selected}><span className={styles.radio} aria-hidden="true"/><div><h3>{title}{selected && <span>Default</span>}</h3><p>{label}</p></div><span className={styles.mark} data-kind={kind} aria-hidden="true">{kind==="visa"?"VISA":kind==="apple"?"Pay":kind==="cash"?<Glyph name="cash"/>:<><i/><i/></>}</span></div>;
}
export function DarkPaymentMethods() {
  return <DarkAccountShell title="Payment methods" variant="payment-methods">
    <section className={styles.wallet}><div><h2>Wallet balance</h2><bdi>45.00<small>₪</small></bdi></div><button type="button" disabled>Top up<Glyph name="plus"/></button></section>
    <section className={styles.methods}><h2>My cards</h2>{methods.slice(0,2).map(method=><MethodRow key={method[0]} method={method}/>)}<Link className={styles.add} href={`${darkPaymentsHref}/add`}>Add new card<Glyph name="add"/></Link></section>
    <section className={styles.methods}><h2>Other methods</h2>{methods.slice(2).map(method=><MethodRow key={method[0]} method={method}/>)}</section>
  </DarkAccountShell>;
}
export function DarkAddCard() {
  return <DarkAccountShell title="Add card" back={darkPaymentsHref} variant="add-card" footer={<button className={shell.primary} type="button" disabled>Save card</button>}>
    <div className={styles.form} aria-describedby="demo-card-note">
      <p className="sr-only" id="demo-card-note">Static demo with masked values. No card data can be entered or saved.</p>
      <div className={styles.preview} aria-hidden="true"><span className={styles.pattern}/><b>VISA</b><span className={styles.chip}/><p>{cardPreview}</p><small>08/28</small><small>ZEINAB ALMUDALAL</small></div>
      <FixtureField label="Card number" value={cardPreview}/><FixtureField label="Name on card" value="ZEINAB ALMUDALAL" dim/>
      <div className={styles.pair}><FixtureField label="Expiry date" value="08/28" dim/><FixtureField label="CVV" value="•••" dim/></div>
      <div className={styles.save}><span>Save card for future orders</span><FixtureSwitch label="Save card for future orders" checked/></div>
      <p className={styles.secure}>🔒 Your data is encrypted and we never store your CVV</p>
    </div>
  </DarkAccountShell>;
}

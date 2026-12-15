import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import status from "../status/status.module.css";
import { DarkOrderHeader } from "./dark-order-details";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkOrderFeedbackGlyph as Glyph } from "./dark-order-feedback-glyph";
import styles from "./dark-order-feedback.module.css";

const home = "/en/dark";
const tags = [["Hot & fresh",false],["Fair price",true],["Good portion",false],["Great packaging",false],["Fast delivery",true],["Great taste",true]] as const;
export function DarkRateOrderScreen() {
  return <div className={styles.screen} lang="en" dir="ltr" data-theme="dark">
    <span className={styles.blob} aria-hidden="true"/><DarkOrderHeader title="Rate order" back={`${home}/notifications`}/>
    <main className={styles.scroll} tabIndex={0} aria-describedby="demo-rating">
      <p id="demo-rating" className="sr-only">Demo rating only. Submit review returns to Home without sending a review.</p>
      <section className={styles.review}><div className={styles.restaurant}><span><Glyph name="rated"/></span><div><h2>Italiano Restaurant</h2><p>Order #258741 · 2 items · ₪52.00</p></div></div><h3>How was your order?</h3><div className={styles.stars} role="img" aria-label="4 out of 5 stars">{Array.from({length:5},(_,i)=><Glyph key={i} name={i===4?"emptyStar":"star"}/>)}</div><strong>Excellent! 4 out of 5</strong></section>
      <section className={styles.feedback}><h2>What did you like most?</h2><div className={styles.tags}>{tags.map(([label,active])=><button type="button" aria-pressed={active} disabled key={label}>{label}</button>)}</div></section>
      <label className={styles.note}>Add a note (optional)<input readOnly value="The food was amazing and the driver was very kind 👌"/></label>
      <section className={styles.driver}><span><Glyph name="bike"/></span><div><h2>Rate the driver</h2><p>Ahmad · Motorbike</p></div><div className={styles.stars} role="img" aria-label="5 out of 5 stars">{Array.from({length:5},(_,i)=><Glyph key={i} name="smallStar"/>)}</div></section>
    </main>
    <footer className={styles.footer}><Link href={home} aria-describedby="demo-rating">Submit review</Link></footer>
  </div>;
}

export function DarkOrderCancelledScreen({ helpHref }: { helpHref?: string }) {
  return <StatusScreen variant="order-cancelled" theme="dark" locale="en" title="Order #258741" backHref={`${home}/orders`} backIcon={<DarkOrdersGlyph name="back"/>} visual={<Glyph name="cancelled"/>} heading="Your order was cancelled" description="We'll refund ₪52.00 to your card within 3–5 business days. Sorry for the inconvenience." descriptionId="demo-refund" footer={<Link className={status.bottomAction} href={home} aria-describedby="demo-cancelled">Back to Home</Link>}>
    <span className="sr-only" id="demo-cancelled">This is a demo cancellation screen. No order was cancelled and no refund is due.</span>
    {helpHref ? <Link className={status.changeMethod} href={helpHref}>Contact support</Link> : <button className={status.changeMethod} type="button" disabled>Contact support</button>}
  </StatusScreen>;
}

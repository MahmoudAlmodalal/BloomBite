import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import styles from "./account-details.module.css";

function StatusHeader({ title, back, subtitle }: { title: string; back: string; subtitle?: string }) {
  return <header className={styles.header}><div className={styles.status}><span>9:41</span><HomeGlyph name="signal" /></div><Link className={styles.back} href={back} aria-label="Back">‹</Link><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div></header>;
}
function Amount({ value, discount = false }: { value: string; discount?: boolean }) { return <bdi dir="ltr" className={discount ? styles.discount : undefined}><small>₪</small><strong>{value}</strong></bdi>; }

export function OrderDetailsScreen() {
  return <main className={styles.screen} lang="en" dir="ltr" data-view="sample-order">
    <StatusHeader title="Order details" subtitle="Sample order #258741" back="/en/orders" />
    <section className={styles.statusCard}><div><h2>Example status: on the way</h2><p>No real delivery</p></div><Link href="/en/orders/258741/tracking">Tracking preview</Link></section>
    <section className={styles.card}><h2>Items (2)</h2>{[["/bloombite/search/napoli.jpg","Margherita Pizza – Italiano Restaurant","Medium • Classic crust","22.00"],["/bloombite/account/pasta-alfredo.jpg","Pasta Alfredo – Italiano Restaurant","Regular size","25.00"]].map(([src,name,detail,price])=><article className={styles.item} key={name}><span><Image src={src} alt="" fill sizes="56px" /></span><div><h3>{name}</h3><p>{detail}</p></div><div><Amount value={price}/><small>x1</small></div></article>)}</section>
    <section className={styles.card}><h2>Sample payment summary</h2>{[["Subtotal","47.00"],["Delivery fee","10.00"],["Discount","5.00-",true]].map(([l,v,d])=><p className={styles.line} key={l as string}><span>{l}</span><Amount value={v as string} discount={Boolean(d)}/></p>)}<hr/><p className={styles.total}><span>Total</span><Amount value="52.00"/></p></section>
    <section className={styles.card}>{[["Delivery address","Home – Al Rimal, Al Shuhada St."],["Payment method","Sample bank card"],["Order time","Dec 12, 08:24 PM"]].map(([l,v])=><p className={styles.meta} key={l}><span /><span><small>{l}</small><strong>{v}</strong></span></p>)}</section>
    <footer className={styles.actions}><Link href="/en/cart">View demo cart</Link><Link href="/en/account/help">Help center</Link></footer>
  </main>;
}

export function AddAddressScreen() {
  return <main className={styles.screen} lang="en" dir="ltr" data-view="add-address"><StatusHeader title="Add address" back="/en/account/addresses" />
    <div className={styles.addMap}><i/><i/><i/><span/></div><h2>Address type</h2><div className={styles.chips}>{["Home","Work","Other"].map((x,i)=><button data-active={i===0} disabled={i!==0} key={x}>{x}</button>)}</div>
    {[["Area & street","Al Rimal, Al Shuhada St."],["Building & floor","Building 12 · Floor 3"],["Landmark (optional)","Opposite Al Shifa Pharmacy"]].map(([l,v])=><label className={styles.input} key={l}><span>{l}</span><input defaultValue={v} readOnly /></label>)}
    <label className={styles.switchRow}>Set as default address<input type="checkbox" checked readOnly /></label>
    <footer className={styles.footer}><button className={styles.primary} disabled>Save address</button></footer></main>;
}

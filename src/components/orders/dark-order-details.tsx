import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkOrderDetailGlyph as Glyph } from "./dark-order-detail-glyph";
import styles from "./dark-order-details.module.css";

const prefix = "/en/dark";
const orderHref = `${prefix}/orders/258741`;
export const darkTrackingHref = `${orderHref}/tracking`;
const items = [["search/napoli.jpg","Margherita Pizza – Italiano Restaurant","Medium • Classic crust","22.00"],["account/pasta-alfredo.jpg","Pasta Alfredo – Italiano Restaurant","Regular size","25.00"]] as const;

export function DarkOrderStatusBar() { return <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal"/></div>; }
export function DarkOrderHeader({ title, back, subtitle, accessory }: { title: string; back: string; subtitle?: string; accessory?: ReactNode }) {
  return <header className={styles.header}><DarkOrderStatusBar/><div className={styles.title} data-subtitle={!!subtitle}><h1>{title}</h1>{subtitle && <small>{subtitle}</small>}</div><Link className={styles.back} href={back} aria-label="Back"><DarkOrdersGlyph name="back"/></Link>{accessory}</header>;
}
function Money({ value, discount = false }: { value: string; discount?: boolean }) { return <bdi data-discount={discount}><strong>{value}</strong><small>₪</small></bdi>; }
function Support({ href, className, name, children }: { href?: string; className: string; name?: string; children: ReactNode }) { return href ? <Link href={href} className={className} aria-label={name}>{children}</Link> : <button disabled className={className} aria-label={name}>{children}</button>; }

export function DarkOrderDetails({ helpHref }: { helpHref?: string }) {
  return <div className={styles.screen} data-theme="dark" lang="en" dir="ltr">
    <DarkOrderHeader title="Order details" subtitle="#258741" back={`${prefix}/orders`} accessory={<Support href={helpHref} className={styles.headerHelp} name="Help"><Glyph name="help"/></Support>}/>
    <main className={styles.scroll} tabIndex={0}>
      <section className={`${styles.card} ${styles.orderStatus}`}><div><h2>Out for delivery</h2><p>Arrives in 12 - 18 min</p></div><Link href={darkTrackingHref}>Track<Glyph name="pin"/></Link></section>
      <section className={styles.card}><h2>Items (2)</h2>{items.map(([photo,name,detail,price])=><article className={styles.item} key={name}><span><Image src={`/bloombite/${photo}`} fill sizes="56px" alt=""/></span><div><h3 title={name}>{name}</h3><p>{detail}</p></div><div><strong>{price}</strong><small>x1</small></div></article>)}</section>
      <section className={`${styles.card} ${styles.bill}`}><h2>Payment summary</h2>{[["Subtotal","47.00"],["Delivery fee","10.00"],["Discount","5.00-"]].map(([label,value])=><div className={styles.line} key={label}><span>{label}</span><Money value={value} discount={label==="Discount"}/></div>)}<hr/><div className={styles.total}><strong>Total</strong><Money value="52.00"/></div></section>
      <section className={`${styles.card} ${styles.meta}`} aria-label="Delivery and payment information">{[["Delivery address","Home – Al Rimal, Al Shuhada St.","address"],["Payment method","Bank card •••• 4821","card"],["Order time","Dec 12, 08:24 PM","time"]].map(([label,value,icon])=><div key={label}><span><Glyph name={icon as "address"|"card"|"time"}/></span><div><small>{label}</small><strong>{value}</strong></div></div>)}</section>
    </main>
    <footer className={styles.actions}><Link href={`${prefix}/cart`}>Reorder<Glyph name="undo"/></Link><Support href={helpHref} className={styles.getHelp}>Get help with order<Glyph name="helpSmall"/></Support></footer>
  </div>;
}

export function DarkLiveTracking({ helpHref }: { helpHref?: string }) {
  return <main className={`${styles.screen} ${styles.tracking}`} lang="en" dir="ltr" data-theme="dark" aria-describedby="demo-tracking">
    <p className="sr-only" id="demo-tracking">This is a static demo. There is no live location, delivery, or driver contact.</p>
    <div className={styles.map} aria-hidden="true"><span className={styles.mapChef}><Glyph name="mapChef"/></span><span className={styles.mapHome}><Glyph name="mapHome"/></span><span className={styles.mapRider}><Glyph name="rider"/></span></div>
    <DarkOrderStatusBar/><Link className={styles.back} href={orderHref} aria-label="Back"><DarkOrdersGlyph name="back"/></Link><button disabled className={styles.share} aria-label="Share"><Glyph name="share"/></button><div className={styles.titlePill}><h1>Track order</h1><small>#258741</small></div><button className={styles.recenter} disabled aria-label="Recenter"><Glyph name="recenter"/></button>
    <section className={styles.sheet}><span className={styles.handle}/><div className={styles.eta}><div><h2>Your driver is on the way</h2><p>Picked up your order from the restaurant 4 min ago</p></div><strong>12-18<small>min</small></strong></div><div className={styles.progress}/><ol className={styles.steps}>{[["Ordered","done"],["Preparing","done"],["On the way","activeBike"],["Delivery","stageHome"]].map(([label,icon],i)=><li data-stage={i} key={label}><span><Glyph name={icon as "done"|"activeBike"|"stageHome"}/></span>{label}</li>)}</ol>
    <div className={styles.driver}><b>A</b><div><h3>Ahmad – Delivery driver</h3><p><Glyph name="driverStar"/>4.9 <span>• Motorbike 4-1287</span></p></div><Support href={helpHref} className={styles.chat} name="Chat"><Glyph name="chat"/></Support><button className={styles.call} disabled aria-label="Call"><Glyph name="phone"/></button></div>
    <Link className={styles.summary} href={orderHref}><Glyph name="receipt"/><span><strong>Order details</strong><small>2 items • ₪52.00 • Bank card</small></span><Glyph name="chevron"/></Link></section>
  </main>;
}

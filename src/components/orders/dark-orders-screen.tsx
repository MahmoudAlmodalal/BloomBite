"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkOrdersGlyph as Glyph } from "./dark-orders-glyph";
import styles from "./orders.module.css";

const filters = [["All","all"],["Preparing","filterChef"],["Out for delivery","filterBike"],["Completed","filterComplete"]] as const;
const orders = [
  {id:"258741",kind:"italiano",logo:"Italiano",date:"Dec 12, 08:24 PM",status:2,note:"Arrives in 25 - 35 min",items:"Margherita Pizza, Pasta Alfredo",photos:["search/napoli.jpg","account/pasta-alfredo.jpg"],total:"52.00"},
  {id:"258630",kind:"burger",logo:"Burger Hub",date:"Dec 12, 07:50 PM",status:1,note:"Your order is being prepared",items:"Classic Burger, French Fries",photos:["home/popular-burger.jpg","account/french-fries.jpg"],total:"39.00"},
  {id:"257980",kind:"pizza",logo:"Pizza Hub",date:"Dec 11, 08:10 PM",status:3,items:"Pepperoni Pizza",photos:["home/offer-pizza.jpg"],total:"48.00"},
  {id:"257441",kind:"home",logo:"",date:"Dec 10, 06:30 PM",status:3,items:"Homemade Veggie Pizza",photos:["results/vegetable-pizza.jpg"],total:"95.00"},
] as const;

function OrderCard({ order, detailsReady }: { order: (typeof orders)[number]; detailsReady: boolean }) {
  return <article className={styles.order}>
    <header><span className={styles.logo} data-kind={order.kind}><Glyph name={order.kind}/> {order.logo}</span>
      <div><h2>#{order.id}</h2><p><Glyph name="calendar" />{order.date}</p></div>
      <div className={styles.statusCol}><span className={styles.pill} data-kind={order.status === 1 ? "preparing" : "other"}><Glyph name={order.status === 1 ? "chef" : order.status === 2 ? "bike" : "check"}/>{filters[order.status][0]}</span>{"note" in order && <p>{order.note}</p>}</div>
    </header>
    <hr/>
    <div className={styles.items}><span className={styles.thumbs}>{order.photos.map(src=><span key={src}><Image src={`/bloombite/${src}`} alt="" fill sizes="56px"/></span>)}</span><div><strong>{order.photos.length} {order.photos.length === 1 ? "item" : "items"}</strong><p>{order.items}</p></div><div className={styles.total}><span>Total</span><bdi><strong>{order.total}</strong><small>₪</small></bdi></div></div>
    <div className={styles.actions}>
      {order.status === 2 && (detailsReady ? <Link href="/en/dark/orders/258741/tracking" className={styles.track}>Track order<Glyph name="pin"/></Link> : <button disabled className={styles.track}>Track order<Glyph name="pin"/></button>)}
      {order.status === 3 && <Link className={styles.reorder} href="/en/dark/cart">Reorder<Glyph name="undo"/></Link>}
      {detailsReady ? <Link className={styles.details} href="/en/dark/orders/258741">Order details<Glyph name="chevron"/></Link> : <button disabled className={styles.details}>Order details<Glyph name="chevron"/></button>}
    </div>
  </article>;
}

export function DarkOrdersScreen({ detailsReady = false }: { detailsReady?: boolean }) {
  const [selected,setSelected] = useState(0);
  return <div className={`${styles.screen} ${styles.darkOrders}`} lang="en" dir="ltr" data-theme="dark">
    <header className={styles.header}><div className={styles.status}><span>9:41</span><HomeGlyph name="signal"/></div><h1>Orders</h1><Link className={styles.bell} href="/en/dark/notifications" aria-label="Notifications"><Glyph name="bell"/></Link></header>
    <div className={styles.filters} role="group" aria-label="Order filters">{filters.map(([label,icon],i)=><button key={label} type="button" onClick={()=>setSelected(i)} aria-pressed={i===selected}><Glyph name={icon}/>{label}</button>)}</div>
    <main className={styles.scroll} aria-label="Orders" tabIndex={0}>{orders.filter(order=>selected===0 || order.status===selected).map(order=><OrderCard key={order.id} order={order} detailsReady={detailsReady}/>)}</main>
    <div className={styles.navPosition}><CartAwareHomeNav locale="en" theme="dark" active="orders" accountHref="/en/dark/account" homeHref="/en/dark" cartHref="/en/dark/cart" /></div>
  </div>;
}

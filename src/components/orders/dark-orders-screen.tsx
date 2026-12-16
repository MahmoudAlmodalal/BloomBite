"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkOrdersGlyph } from "./dark-orders-glyph";
import { DarkArOrdersGlyph } from "./dark-ar-orders-glyph";
import styles from "./orders.module.css";

const filters = [["All","all"],["Preparing","filterChef"],["Out for delivery","filterBike"],["Completed","filterComplete"]] as const;
const orders = [
  {id:"258741",kind:"italiano",logo:"Italiano",date:"Dec 12, 08:24 PM",status:2,items:"Margherita Pizza, Pasta Alfredo",photos:["search/napoli.jpg","account/pasta-alfredo.jpg"],total:"52.00"},
  {id:"258630",kind:"burger",logo:"Burger Hub",date:"Dec 12, 07:50 PM",status:1,items:"Classic Burger, French Fries",photos:["home/popular-burger.jpg","account/french-fries.jpg"],total:"39.00"},
  {id:"257980",kind:"pizza",logo:"Pizza Hub",date:"Dec 11, 08:10 PM",status:3,items:"Pepperoni Pizza",photos:["home/offer-pizza.jpg"],total:"48.00"},
  {id:"257441",kind:"home",logo:"",date:"Dec 10, 06:30 PM",status:3,items:"Homemade Veggie Pizza",photos:["results/vegetable-pizza.jpg"],total:"95.00"},
] as const;

const arFilters = [["الكل", "all"], ["قيد التحضير", "filterChef"], ["جاري التوصيل", "filterBike"], ["مكتمل", "filterComplete"]] as const;
const arOrders = [
  { ...orders[0], date:"12 ديسمبر، 08:24 م", items:"بيتزا مارغريتا، باستا ألفريدو", total:"52.00" },
  { ...orders[1], date:"12 ديسمبر، 07:50 م", items:"برجر كلاسيك، بطاطا مقلية", total:"39.00" },
  { ...orders[2], date:"11 ديسمبر، 08:10 م", items:"بيتزا بيبروني", total:"48.00" },
  { ...orders[3], date:"10 ديسمبر، 06:30 م", items:"بيتزا خضار منزلية", total:"95.00" },
] as const;

function OrderCard({ order, detailsReady, ar, root }: { order: (typeof orders)[number] | (typeof arOrders)[number]; detailsReady: boolean; ar: boolean; root: string }) {
  const Glyph = ar ? DarkArOrdersGlyph : DarkOrdersGlyph;
  return <article className={styles.order}>
    <header><span className={styles.logo} data-kind={order.kind}><Glyph name={order.kind}/> {order.logo}</span>
      <div><h2><bdi>#{order.id}</bdi></h2><p><Glyph name="calendar" />{order.date}</p></div>
      <div className={styles.statusCol}><span className={styles.pill} data-kind={order.status === 1 ? "preparing" : "other"}><Glyph name={order.status === 1 ? "chef" : order.status === 2 ? "bike" : "check"}/>{(ar ? arFilters : filters)[order.status][0]}</span></div>
    </header>
    <hr/>
    <div className={styles.items}><span className={styles.thumbs}>{order.photos.map(src=><span key={src}><Image src={`/bloombite/${src}`} alt="" fill sizes="56px"/></span>)}</span><div><strong>{order.photos.length} {ar ? "صنف" : order.photos.length === 1 ? "item" : "items"}</strong><p>{order.items}</p></div><div className={styles.total}><span>{ar ? "الإجمالي" : "Total"}</span><bdi><strong>{order.total}</strong><small>₪</small></bdi></div></div>
    {detailsReady && <div className={styles.actions}>
      <Link href={`${root}/orders/258741/tracking`} className={styles.track}>{ar ? "معاينة التتبّع" : "Tracking preview"}<Glyph name="pin"/></Link>
      <Link className={styles.details} href={`${root}/orders/258741`}>{ar ? "تفاصيل تجريبية" : "Sample details"}<Glyph name="chevron"/></Link>
    </div>}
  </article>;
}

export function DarkOrdersScreen({ detailsReady = false, locale = "en", accountHref }: { detailsReady?: boolean; locale?: "ar" | "en"; accountHref?: string }) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArOrdersGlyph : DarkOrdersGlyph;
  const root = ar ? "/ar/dark" : "/en/dark";
  const [selected,setSelected] = useState(0);
  return <div className={`${styles.screen} ${styles.darkOrders}`} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme="dark">
    <header className={styles.header}><div className={styles.status} dir="ltr"><span>9:41</span><HomeGlyph name="signal"/></div><h1>{ar ? "الطلبات" : "Orders"}</h1><Link className={styles.bell} href={`${root}/notifications?from=orders`} aria-label={ar ? "الإشعارات" : "Notifications"}><Glyph name="bell"/></Link></header>
    <div className={styles.filters} role="group" aria-label={ar ? "تصفية الطلبات" : "Order filters"}>{(ar ? arFilters : filters).map(([label,icon],i)=><button key={label} type="button" onClick={()=>setSelected(i)} aria-pressed={i===selected}><Glyph name={icon}/>{label}</button>)}</div>
    <main className={styles.scroll} aria-label={ar ? "الطلبات" : "Orders"} tabIndex={0}><p className={styles.demoNotice}>{ar ? "هذه طلبات تجريبية ثابتة، وليست سجل طلباتك." : "These are static examples, not your order history."}</p>{(ar ? arOrders : orders).filter(order=>selected===0 || order.status===selected).map(order=><OrderCard key={order.id} order={order} detailsReady={detailsReady && order.id === "258741"} ar={ar} root={root}/>)}</main>
    <div className={styles.navPosition}><CartAwareHomeNav locale={locale} theme="dark" active="orders" accountHref={ar ? accountHref : "/en/dark/account"} homeHref={root} cartHref={`${root}/cart`} /></div>
  </div>;
}

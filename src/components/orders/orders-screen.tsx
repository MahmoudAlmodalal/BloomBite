"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CartGlyph } from "../checkout/cart-glyph";
import { HomeGlyph } from "../home/home-glyph";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { OrdersGlyph } from "./orders-glyph";
import styles from "./orders.module.css";

const filters = ["All", "Preparing", "Out for delivery", "Completed"] as const;
const orders = [
  { id: "258741", logo: "Italiano", logoKind: "italiano", date: "Dec 12, 08:24 PM", status: "Out for delivery", statusKind: "delivery", photos: ["/bloombite/search/napoli.jpg", "/bloombite/account/pasta-alfredo.jpg"], count: "2 items", items: "Margherita Pizza, Pasta Alfredo", total: "52.00" },
  { id: "258630", logo: "Burger Hub", logoKind: "burger", date: "Dec 12, 07:50 PM", status: "Preparing", statusKind: "preparing", photos: ["/bloombite/home/popular-burger.jpg", "/bloombite/account/french-fries.jpg"], count: "2 items", items: "Classic Burger, French Fries", total: "39.00" },
  { id: "257980", logo: "Pizza Hub", logoKind: "pizza", date: "Dec 11, 08:10 PM", status: "Completed", statusKind: "completed", photos: ["/bloombite/home/offer-pizza.jpg"], count: "1 item", items: "Pepperoni Pizza", total: "48.00" },
  { id: "257441", logo: "", logoKind: "home", date: "Dec 10, 06:30 PM", status: "Completed", statusKind: "completed", photos: ["/bloombite/results/vegetable-pizza.jpg"], count: "1 item", items: "Homemade Veggie Pizza", total: "95.00" },
] as const;

export function OrdersScreen() {
  const [selected, setSelected] = useState<(typeof filters)[number]>("All");
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Orders</h1>
        <Link className={styles.back} href="/en" aria-label="Back"><CartGlyph name="back" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <p className={styles.demoNotice}>These are static examples, not your order history.</p>
        <div className={styles.filters} role="group" aria-label="Order filters">
          {filters.map((filter) => <button key={filter} type="button" onClick={() => setSelected(filter)} aria-pressed={filter === selected}>{filter}</button>)}
        </div>
        {orders.filter((order) => selected === "All" || selected === order.status).map((order) => (
          <article className={styles.order} key={order.id}>
            <header>
              <span className={styles.logo} data-kind={order.logoKind}>{order.logo && <CartGlyph name={order.logoKind === "burger" ? "burger" : "chef"} />}{order.logo}</span>
              <div><h2 dir="ltr">#{order.id}</h2><p><OrdersGlyph name="calendar" />{order.date}</p></div>
              <div className={styles.statusCol}>
                <span className={styles.pill} data-kind={order.statusKind}><OrdersGlyph name={order.statusKind === "delivery" ? "bike" : order.statusKind === "preparing" ? "chef" : "check"} />{order.status}</span>
              </div>
            </header>
            <div className={styles.items}>
              <span className={styles.thumbs}>{order.photos.map((src) => <span key={src}><Image src={src} alt="" fill sizes="56px" /></span>)}</span>
              <div><strong>{order.count}</strong><p>{order.items}</p></div>
              <div className={styles.total}><span>Total</span><bdi dir="ltr"><small>₪</small><strong>{order.total}</strong></bdi></div>
            </div>
            {order.id === "258741" && <div className={styles.actions}>
              <Link className={styles.track} href="/en/orders/258741/tracking">Tracking preview<OrdersGlyph name="pin" /></Link>
              <Link className={styles.details} href="/en/orders/258741">Sample details<OrdersGlyph name="chevron" /></Link>
            </div>}
          </article>
        ))}
      </main>
      <div className={styles.navPosition}><CartAwareHomeNav locale="en" active="orders" homeHref="/en" cartHref="/en/cart" accountHref="/en/account" /></div>
    </div>
  );
}

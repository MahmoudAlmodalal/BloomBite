import Image from "next/image";
import Link from "next/link";
import { CartGlyph } from "../checkout/cart-glyph";
import { HomeGlyph } from "../home/home-glyph";
import { HomeNav } from "../home/home-nav";
import home from "../home/home.module.css";
import { OrdersGlyph } from "./orders-glyph";
import styles from "./orders.module.css";

const filters = ["All", "Preparing", "Out for delivery", "Completed"] as const;
const orders = [
  { id: "258741", logo: "Italiano", logoKind: "italiano", date: "Dec 12, 08:24 PM", status: "Out for delivery", statusKind: "delivery", note: "Arrives in 25 - 35 min" as string | undefined, photos: ["/bloombite/search/napoli.jpg", "/bloombite/home/popular-burger.jpg"], count: "2 items", items: "Margherita Pizza, Pasta Alfredo", total: "52.00", actions: [["Track order", "/en/orders/258741/tracking"], ["Order details", "/en/orders/258741"]] },
  { id: "258630", logo: "Burger Hub", logoKind: "burger", date: "Dec 12, 07:50 PM", status: "Preparing", statusKind: "preparing", note: "Your order is being prepared" as string | undefined, photos: ["/bloombite/home/popular-burger.jpg", "/bloombite/home/popular-burger.jpg"], count: "2 items", items: "Classic Burger, French Fries", total: "39.00", actions: [["Order details", "/en/orders/258741"]] },
  { id: "257980", logo: "Pizza Hub", logoKind: "pizza", date: "Dec 11, 08:10 PM", status: "Completed", statusKind: "completed", photos: ["/bloombite/search/napoli.jpg"], count: "1 item", items: "Pepperoni Pizza", total: "48.00", actions: [["Reorder", "/en/cart"], ["Order details", "/en/orders/258741"]] },
  { id: "257441", logo: "", logoKind: "home", date: "Dec 10, 06:30 PM", status: "Completed", statusKind: "completed", photos: ["/bloombite/home/popular-burger.jpg"], count: "1 item", items: "Family Meal", total: "95.00", actions: [["Reorder", "/en/cart"], ["Order details", "/en/orders/258741"]] },
] as const;

export function OrdersScreen() {
  return (
    <div className={styles.screen} lang="en" dir="ltr" data-theme="light">
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.header}>
        <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
        <h1>Orders</h1>
        <Link className={styles.back} href="/en" aria-label="Back"><CartGlyph name="back" /></Link>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.filters} role="list" aria-label="Order filters">
          {filters.map((filter, index) => <button key={filter} type="button" disabled={index !== 0} aria-pressed={index === 0}>{filter}</button>)}
        </div>
        {orders.map((order) => (
          <article className={styles.order} key={order.id}>
            <header>
              <span className={styles.logo} data-kind={order.logoKind}>{order.logo && <CartGlyph name={order.logoKind === "burger" ? "burger" : "chef"} />}{order.logo}</span>
              <div><h2 dir="ltr">#{order.id}</h2><p><OrdersGlyph name="calendar" />{order.date}</p></div>
              <div className={styles.statusCol}>
                <span className={styles.pill} data-kind={order.statusKind}><OrdersGlyph name={order.statusKind === "delivery" ? "bike" : order.statusKind === "preparing" ? "chef" : "check"} />{order.status}</span>
                {"note" in order && order.note ? <p>{order.note}</p> : null}
              </div>
            </header>
            <div className={styles.items}>
              <span className={styles.thumbs}>{order.photos.map((src) => <span key={src}><Image src={src} alt="" fill sizes="56px" /></span>)}</span>
              <div><strong>{order.count}</strong><p>{order.items}</p></div>
              <div className={styles.total}><span>Total</span><bdi dir="ltr"><small>₪</small><strong>{order.total}</strong></bdi></div>
            </div>
            <div className={styles.actions}>
              {order.actions.map(([label, href]) => <Link key={label} className={label === "Track order" ? styles.track : label === "Reorder" ? styles.reorder : styles.details} href={href}>{label}{label === "Track order" && <OrdersGlyph name="pin" />}{label === "Reorder" && <OrdersGlyph name="undo" />}{label === "Order details" && <OrdersGlyph name="chevron" />}</Link>)}
            </div>
          </article>
        ))}
      </main>
      <div className={home.navFade}><HomeNav locale="en" active="orders" homeHref="/en" cartHref="/en/cart" accountHref="/en/account" cartCount={2} /><span className={home.homeIndicator} aria-hidden="true" /></div>
    </div>
  );
}

import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { DiscoveryGlyph } from "./discovery-glyph";
import styles from "./notifications-dark.module.css";

const groups = [
  { name: "Today", cards: [
    { icon: "bike", title: "Your order is on the way", time: "Now", detail: "Driver Ahmad is 5 minutes away. Get ready!", height: 108 },
    { icon: "tag", title: "30% off at Ramen House", time: "12:40 PM", detail: "A special offer on all ramen dishes, today only", height: 146 },
    { icon: "check", title: "Payment successful", time: "12:05 PM", detail: "You paid ₪91 via Apple Pay • Order #BB-2481", height: 95 },
  ] },
  { name: "Yesterday", cards: [
    { icon: "star", title: "How was your order?", time: "9:15 PM", detail: "Rate your Crispy Wings order and help others choose", height: 118 },
    { icon: "gift", title: "+45 points earned", time: "8:40 PM", detail: "Your balance is 320 points = ₪8 off", height: 74 },
  ] },
  { name: "This week", cards: [
    { icon: "freeBike", title: "Free delivery all weekend", time: "Sunday", detail: "On all participating restaurants, Thursday to Saturday", height: 92 },
    { icon: "shield", title: "New sign-in", time: "Saturday", detail: "Your account was accessed from iPhone 15 • Riyadh", height: 92 },
  ] },
] as const;

export function NotificationsDarkScreen() {
  return <div className={styles.screen} lang="en" dir="ltr" data-theme="dark">
    <header className={styles.header}>
      <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <Link href="/en/dark" aria-label="Back" className={styles.back}><DiscoveryGlyph name="noticeBack" /></Link>
      <h1>Notifications</h1>
    </header>
    <main className={styles.content}>
      <div className={styles.tabs} aria-label="Notification categories">
        {["All (3)", "Orders", "Offers", "Account"].map((label, i) => <button key={label} type="button" aria-pressed={i === 0} disabled>{label}</button>)}
      </div>
      {groups.map(({ name, cards }, group) => <section className={styles.group} key={name}>
        <h2>{name}</h2>
        {cards.map(({ icon, title, time, detail, height }) => <article className={styles.card} data-unread={group === 0} key={title} style={{ minHeight: height }}>
          {group === 0 && <span className={styles.unread} aria-label="Unread" />}
          <span className={styles.icon} data-icon={icon}><DiscoveryGlyph name={icon} /></span>
          <div className={styles.copy}>
            <div className={styles.title}><h3>{title}</h3><span>{time}</span></div>
            <p>{detail}</p>
            {icon === "bike" && <Link className={styles.track} href="/en/dark/orders/258741/tracking">Track order<DiscoveryGlyph name="track" /></Link>}
            {icon === "tag" && <div className={styles.promo}><Image src="/bloombite/home/restaurant-ramen.png" width={64} height={48} alt="" /><small>Code RAMEN30 • Ends tonight</small></div>}
            {icon === "star" && <Link className={styles.stars} href="/en/dark/orders/258741/rate" aria-label="Rate order">{Array.from({ length: 5 }, (_, i) => <DiscoveryGlyph key={i} name="rating" />)}</Link>}
          </div>
        </article>)}
      </section>)}
    </main>
    <div className={styles.indicator} aria-hidden="true" />
  </div>;
}

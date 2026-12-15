import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { InfoGlyph, MiniMap } from "./restaurant-info-glyph";
import styles from "./restaurant-info.module.css";
import shared from "./restaurant.module.css";

const root = "/en/dark/restaurant";
const ramen = "restaurant-ramen.png";
const chicken = "kitchen-mohammad.jpg";
const gyoza = "kitchen-souad.jpg";
const photos = ["restaurant-wings.jpg", gyoza, "offer-pizza.jpg", chicken, ramen];

function Photo({ file }: { file: string }) {
  return <Image className={styles.photo} src={`/bloombite/home/${file}`} width={64} height={64} alt="" />;
}

function InfoFrame({ page, children }: { page: "about" | "reviews"; children: ReactNode }) {
  const about = page === "about";
  return <div className={styles.screen} data-page={page} data-theme="dark" lang="en" dir="ltr">
    <header className={styles.header}>
      <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.headerRow}>
        <button type="button" disabled aria-label={about ? "Favorite" : "Share"}><InfoGlyph name={about ? "heart" : "share"} /></button>
        <Link href={root} aria-label="Back"><InfoGlyph name={about ? "aboutBack" : "reviewBack"} /></Link>
        <h1>{about ? "About" : "Customer reviews"}</h1>
      </div>
      <nav aria-label="Restaurant" className={styles.tabs}><Link href={root}>Menu</Link>
        {about ? <Link href={`${root}/reviews`}>Reviews</Link> : <span aria-current="page">Reviews</span>}
        {about ? <span aria-current="page">About</span> : <button type="button" disabled>About</button>}
      </nav>
    </header>
    <main className={styles.main} tabIndex={0}>{children}</main>
    <div className={styles.indicator} aria-hidden="true" />
  </div>;
}

const facts = [
  ["clock", "Opening hours", "Daily 12:00 PM – 11:30 PM"], ["box", "Minimum order", "₪25"],
  ["bike", "Delivery", "Free over ₪50  •  20–30 min"], ["wallet", "Payment methods", "Cash on delivery, card"],
] as const;
const trust = [["verified", "Verified orders"], ["hygiene", "Excellent hygiene"], ["safe", "Safe packaging"]] as const;

export function RestaurantAboutScreen() {
  return <InfoFrame page="about">
    <section className={styles.identity} aria-label="Restaurant details">
      <Photo file={ramen} />
      <div><div><h2>Samboro Ramen</h2><span className={`${shared.openStatus} ${styles.open}`}>Open now</span></div>
        <p>Japanese • Ramen • Noodles</p><span className={styles.identityScore}><InfoGlyph name="summaryStar" />4.7 (3.2K reviews)</span></div>
    </section>
    <p className={styles.aboutCopy}>A family Japanese kitchen serving fresh ramen in broth slow-cooked for 12 hours, and gyoza handmade daily.</p>
    <dl className={styles.facts}>{facts.map(([icon,label,value]) => <div className={styles.fact} key={label}>
      <span><InfoGlyph name={icon} /></span><div><dt>{label}</dt><dd>{value}</dd></div>
    </div>)}</dl>
    <section className={styles.location} aria-label="Location">
      <h2>Location <InfoGlyph name="pin" /></h2>
      <div className={styles.map} role="img" aria-label="Illustration of the restaurant location"><MiniMap /><span><InfoGlyph name="mapPin" /></span></div>
      <p>Al Rimal, Omar Al Mukhtar St., opposite Al Jundi Park</p>
      <div className={styles.distance}><b>1.2 km away</b><span>•</span><button type="button" disabled>Open in Maps</button></div>
    </section>
    <ul className={styles.trust}>{trust.map(([icon,label]) => <li key={icon}><InfoGlyph name={icon} /><span>{label}</span></li>)}</ul>
    <button type="button" className={styles.primary} disabled><InfoGlyph name="phone" />Call restaurant</button>
    <button type="button" className={styles.report} disabled><InfoGlyph name="flag" />Report an issue with the restaurant</button>
  </InfoFrame>;
}

const scores = [[5,82,123],[4,10,15],[3,5,7.5],[2,2,5],[1,1,5]] as const;
const highlights = [["Delicious food","1.2K"],["Great packaging","435"],["Fast delivery","754"],["High quality","234"]] as const;
const reviews = [
  { name: "Ahmad M.", time: "2 days ago", count: 24, dish: "Grilled Chicken Ramen", body: "The ramen was delicious, arrived hot and the packaging was great. Will definitely order again.", photos: [chicken, gyoza], stars: 5 },
  { name: "Sara A.", time: "3 days ago", count: 22, dish: "Spicy Miso Ramen", body: "Great flavor and good portion, wish you'd add more sauce options.", reply: "Thanks Sara! We're adding new sauces next week.", stars: 4 },
] as const;

function Stars({ count = 5, small = false }: { count?: number; small?: boolean }) {
  return <span role="img" aria-label={`${count} out of 5 stars`} className={styles.stars}>{Array.from({ length: 5 }, (_, i) => <span key={i} data-empty={i >= count}><InfoGlyph name={small ? "smallStar" : "star"} /></span>)}</span>;
}

export function RestaurantReviewsScreen() {
  return <InfoFrame page="reviews">
    <section className={styles.scoreCard} aria-label="Rating summary">
      <div><strong>4,7</strong><Stars /><p>3.2K reviews</p></div>
      <ol>{scores.map(([stars,percent,width]) => <li key={stars}>
        <b>{stars}</b><InfoGlyph name="summaryStar" /><span className={styles.bar}><i style={{ width: `${width / 144 * 100}%` }} /></span><span>{percent}%</span>
      </li>)}</ol>
    </section>
    <section className={styles.highlights}><h2>What customers loved</h2><div>{highlights.map(([label,n]) => <span key={label}><InfoGlyph name="check" />{label}<small>{n}</small></span>)}</div></section>
    <section className={styles.gallery}><div className={styles.sectionTitle}><h2>Customer photos</h2><button type="button" disabled>See all</button></div>
      <div>{photos.map((file,i) => i === 4 ? <span key={file} className={styles.morePhotos}><Photo file={file} /><b>+44</b></span> : <Photo key={file} file={file} />)}</div>
    </section>
    <div className={`${styles.sectionTitle} ${styles.reviewTitle}`}><h2>Customer reviews</h2><button type="button" disabled><InfoGlyph name="sort" />Newest first<InfoGlyph name="down" /></button></div>
    <div className={styles.filters} aria-label="Review filters" tabIndex={0}>
      <button type="button" aria-pressed="true" disabled>All</button><button type="button" disabled><InfoGlyph name="image" />With photos</button>
      <button type="button" disabled><InfoGlyph name="chipStar" />5 stars</button><button type="button" disabled><InfoGlyph name="chipStar" />4 stars</button><button type="button" disabled>Lowest rated</button>
    </div>
    {reviews.map((review,i) => <article key={review.name} className={styles.review}>
      <header><span className={styles.avatar} data-alt={i > 0}>{review.name[0]}</span><div>
        <div><h3>{review.name}</h3><span className={styles.verified}><InfoGlyph name="verifiedSmall" />Verified order</span></div>
        <div><Stars count={review.stars} small /><span>{review.time}</span></div>
      </div></header>
      <p>{review.body}</p>
      {"photos" in review && <div className={styles.reviewPhotos}>{review.photos.map(file => <Photo file={file} key={file} />)}</div>}
      {"reply" in review && <div className={styles.reply}><strong><InfoGlyph name="store" />Restaurant reply</strong><p>{review.reply}</p></div>}
      <footer><span>Meal: <strong>{review.dish}</strong></span><button type="button" disabled><InfoGlyph name="thumb" />Helpful ({review.count})</button></footer>
    </article>)}
    <button type="button" className={styles.primary} disabled>See all reviews</button>
    <p className={styles.trustNote}><InfoGlyph name="trust" />Only customers who received their order can review, so all reviews are real.</p>
  </InfoFrame>;
}

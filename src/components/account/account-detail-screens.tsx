import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import styles from "./account-details.module.css";

function StatusHeader({ title, back, subtitle }: { title: string; back: string; subtitle?: string }) {
  return <header className={styles.header}><div className={styles.status}><span>9:41</span><HomeGlyph name="signal" /></div><Link className={styles.back} href={back} aria-label="Back">‹</Link><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div></header>;
}
function Amount({ value, discount = false }: { value: string; discount?: boolean }) { return <bdi dir="ltr" className={discount ? styles.discount : undefined}><small>₪</small><strong>{value}</strong></bdi>; }

export function OrderDetailsScreen() {
  return <main className={styles.screen} lang="en" dir="ltr">
    <StatusHeader title="Order details" subtitle="#258741" back="/en/orders" />
    <section className={styles.statusCard}><div><h2>Out for delivery</h2><p>Arrives in 12 - 18 min</p></div><Link href="/en/orders/258741/tracking">Track</Link></section>
    <section className={styles.card}><h2>Items (2)</h2>{[["/bloombite/search/napoli.jpg","Margherita Pizza – Italiano Restaurant","Medium • Classic crust","22.00"],["/bloombite/account/pasta-alfredo.jpg","Pasta Alfredo – Italiano Restaurant","Regular size","25.00"]].map(([src,name,detail,price])=><article className={styles.item} key={name}><span><Image src={src} alt="" fill sizes="56px" /></span><div><h3>{name}</h3><p>{detail}</p></div><div><Amount value={price}/><small>x1</small></div></article>)}</section>
    <section className={styles.card}><h2>Payment summary</h2>{[["Subtotal","47.00"],["Delivery fee","10.00"],["Discount","5.00-",true]].map(([l,v,d])=><p className={styles.line} key={l as string}><span>{l}</span><Amount value={v as string} discount={Boolean(d)}/></p>)}<hr/><p className={styles.total}><span>Total</span><Amount value="52.00"/></p></section>
    <section className={styles.card}>{[["Delivery address","Home – Al Rimal, Al Shuhada St."],["Payment method","Bank card •••• 4821"],["Order time","Dec 12, 08:24 PM"]].map(([l,v])=><p className={styles.meta} key={l}><span /><span><small>{l}</small><strong>{v}</strong></span></p>)}</section>
    <footer className={styles.actions}><Link href="/en/cart">Reorder</Link><Link href="/en/account/help">Get help with order</Link></footer>
  </main>;
}

export function LiveTrackingScreen() {
  return <main className={styles.tracking} lang="en" dir="ltr">
    <div className={styles.map}><i/><i/><i/><span className={styles.restaurant}/><span className={styles.rider}/><span className={styles.home}/></div>
    <div className={styles.status}><span>9:41</span><HomeGlyph name="signal" /></div><Link className={styles.back} href="/en/orders/258741" aria-label="Back">‹</Link><div className={styles.titlePill}><h1>Track order</h1><span>#258741</span></div>
    <section className={styles.sheet}><span className={styles.handle}/><div className={styles.eta}><div><h2>Your driver is on the way</h2><p>Picked up your order from the restaurant 4 min ago</p></div><strong>12-18<small>min</small></strong></div><div className={styles.progress}/><ol className={styles.steps}>{["Ordered","Preparing","On the way","Delivery"].map((s,i)=><li data-on={i<3} key={s}><span/>{s}</li>)}</ol><div className={styles.driver}><b>A</b><div><h3>Ahmad – Delivery driver</h3><p>4.9 • Motorbike 4-1287</p></div><Link href="/en/account/help">Chat</Link><button disabled>Call</button></div><Link className={styles.summaryLink} href="/en/orders/258741"><span>Order details</span><small>2 items • ₪52.00 • Bank card</small></Link></section>
  </main>;
}

export function AddAddressScreen() {
  return <main className={styles.screen} lang="en" dir="ltr" data-view="add-address"><StatusHeader title="Add address" back="/en/account/addresses" />
    <div className={styles.addMap}><i/><i/><i/><span/></div><h2>Address type</h2><div className={styles.chips}>{["Home","Work","Other"].map((x,i)=><button data-active={i===0} disabled={i!==0} key={x}>{x}</button>)}</div>
    {[["Area & street","Al Rimal, Al Shuhada St."],["Building & floor","Building 12 · Floor 3"],["Landmark (optional)","Opposite Al Shifa Pharmacy"]].map(([l,v])=><label className={styles.input} key={l}><span>{l}</span><input defaultValue={v} readOnly /></label>)}
    <label className={styles.switchRow}>Set as default address<input type="checkbox" checked readOnly /></label>
    <footer className={styles.footer}><button className={styles.primary} disabled>Save address</button></footer></main>;
}

const dishes1 = [["Pasta Alfredo","4.7","28.00","/bloombite/account/pasta-alfredo.jpg"],["Margherita Pizza","4.8","22.00","/bloombite/search/napoli.jpg"],["Pepperoni Pizza","4.8","25.00","/bloombite/home/offer-pizza.jpg"]] as const;
const dishes2=[["French Fries","4.8 (560)","12.00","/bloombite/account/french-fries.jpg"],["Crispy Chicken Burger","4.7 (890)","24.00","/bloombite/account/crispy-chicken-burger.jpg"],["Classic Burger","4.8 (2,340)","25.00","/bloombite/home/popular-burger.jpg"]] as const;
function FavoriteGroup({restaurant,kind,dishes}: {restaurant:string;kind:string;dishes:readonly (readonly [string,string,string,string])[]}) { return <section className={styles.favoriteGroup}><Link className={styles.restaurant} href="/en/restaurant"><span className={styles.logo} data-kind={kind}>{restaurant.split(" ")[0]}</span><div><h2>{restaurant}</h2><p>{kind === "burger" ? "Burgers & fast food" : "Authentic Italian dishes"}</p><small>4.8 (1,590) | 25 - 35 min</small></div></Link><div className={styles.dishes}>{dishes.map(([n,r,p,src])=><Link className={styles.dish} href="/en/product" key={n}><span><Image src={src} alt="" fill sizes="119px" /></span><h3>{n}</h3><small>★ {r}</small><div><Amount value={p}/><b>+</b></div></Link>)}</div></section>; }
export function FavoritesScreen() { return <main className={styles.screen} lang="en" dir="ltr"><StatusHeader title="Favorites" back="/en/account" /><p className={styles.craving}>What are you craving?</p><FavoriteGroup restaurant="Italiano Restaurant" kind="italiano" dishes={dishes1}/><FavoriteGroup restaurant="Burger Hub" kind="burger" dishes={dishes2}/></main>; }

export function PaymentMethodsScreen() { return <main className={styles.screen} lang="en" dir="ltr"><StatusHeader title="Payment methods" back="/en/account" />
  <section className={styles.wallet}><div><p>Wallet balance</p><strong>45.00<small>₪</small></strong></div><button disabled>Top up</button></section><h2>My cards</h2>
  {[["Visa •••• 4821","Expires 08/28",true],["Mastercard •••• 7710","Expires 11/27",false]].map(([n,e,d])=><div className={styles.method} data-active={d} key={n as string}><span/><div><h3>{n}{d && <small>Default</small>}</h3><p>{e}</p></div><b>{String(n).startsWith("Visa")?"VISA":"●●"}</b></div>)}<button className={styles.add} disabled>Add new card</button><h2>Other methods</h2>{[["Apple Pay","Fast & secure payment"],["Cash on delivery","Pay the driver in cash"]].map(([n,d])=><div className={styles.method} key={n}><span/><div><h3>{n}</h3><p>{d}</p></div><b>{n==="Apple Pay"?"Pay":"₪"}</b></div>)}</main>; }

const notifications=[["Today","Your order is on the way","Now","Driver Ahmad is 5 minutes away. Get ready!","Track order"],["","30% off at Ramen House","12:40 PM","A special offer on all ramen dishes, today only","Code RAMEN30 • Ends tonight"],["","Payment successful","12:05 PM","You paid ₪91 via Apple Pay • Order #BB-2481",""],["Yesterday","How was your order?","9:15 PM","Rate your Crispy Wings order and help others choose","★★★★★"],["","+45 points earned","8:40 PM","Your balance is 320 points = ₪8 off",""],["This week","Free delivery all weekend","Sunday","On all participating restaurants, Thursday to Saturday",""],["","New sign-in","Saturday","Your account was accessed from iPhone 15 • Riyadh",""]] as const;
export function NotificationsScreen() { return <main className={styles.notifications} lang="en" dir="ltr"><header className={styles.top}><span>9:41</span><HomeGlyph name="signal"/><Link href="/en/account">‹</Link><h1>Notifications</h1></header><div className={styles.tabs}>{["All (3)","Orders","Offers","Account"].map((x,i)=><button data-active={i===0} disabled={i!==0} key={x}>{x}</button>)}</div>{notifications.map(([g,t,time,body,extra],i)=><section key={t}>{g && <h2>{g}</h2>}<article data-unread={i<3}><span className={styles.noticeIcon}/><div><h3>{t}<time>{time}</time></h3><p>{body}</p>{extra && (extra==="Track order"?<Link href="/en/orders/258741/tracking">{extra}</Link>:<small>{extra}</small>)}</div></article></section>)}</main>; }

export function LanguageScreen() { return <main className={styles.screen} lang="en" dir="ltr"><StatusHeader title="Language" back="/en/account/settings" /><h2 className={styles.languageTitle}>Choose app language</h2><p className={styles.languageText}>The layout direction changes automatically with the language.</p>{[["ع","العربية","Arabic · right-to-left"],["En","English","English · left-to-right"]].map(([mark,name,detail],i)=> i===0 ? <button className={styles.language} type="button" disabled key={name}><span>{mark}</span><div><h3>{name}</h3><p>{detail}</p></div><input type="radio" checked={false} readOnly aria-label={name} /></button> : <Link className={styles.language} data-active href="/en/account/settings/language" key={name}><span>{mark}</span><div><h3>{name}</h3><p>{detail}</p></div><input type="radio" checked readOnly aria-label={name} /></Link>)}<footer className={styles.footer}><Link className={styles.primary} href="/en">Apply</Link></footer></main>; }

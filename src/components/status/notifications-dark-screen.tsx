import Image from "next/image";
import Link from "next/link";
import { HomeGlyph } from "../home/home-glyph";
import { DiscoveryGlyph } from "./discovery-glyph";
import { DarkArDiscoveryGlyph } from "./dark-ar-discovery-glyph";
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

const arGroups = [
  {
    "name": "اليوم",
    "cards": [
      {
        "icon": "bike",
        "title": "طلبك في الطريق",
        "time": "الآن",
        "detail": "المندوب أحمد على بعد ٥ دقائق من موقعك. جهّز حالك!",
        "height": 128
      },
      {
        "icon": "tag",
        "title": "خصم ٣٠٪ من رامن هاوس",
        "time": "١٢:٤٠ م",
        "detail": "عرض خاص لك على كل أطباق الرامن اليوم فقط",
        "height": 146
      },
      {
        "icon": "check",
        "title": "تم الدفع بنجاح",
        "time": "١٢:٠٥ م",
        "detail": "دفعت ٩١ ₪ عبر Apple Pay • طلب #BB-2481",
        "height": 74
      }
    ]
  },
  {
    "name": "أمس",
    "cards": [
      {
        "icon": "star",
        "title": "كيف كان طلبك؟",
        "time": "٩:١٥ م",
        "detail": "قيّم طلبك من كرسبي وينغز وساعد غيرك يختار",
        "height": 98
      },
      {
        "icon": "gift",
        "title": "زادت نقاطك +٤٥",
        "time": "٨:٤٠ م",
        "detail": "صار رصيدك ٣٢٠ نقطة = ٨ ₪ خصم",
        "height": 74
      }
    ]
  },
  {
    "name": "هذا الأسبوع",
    "cards": [
      {
        "icon": "freeBike",
        "title": "توصيل مجاني طول الويكند",
        "time": "الأحد",
        "detail": "على كل المطاعم المشاركة من الخميس للسبت",
        "height": 72
      },
      {
        "icon": "shield",
        "title": "تسجيل دخول جديد",
        "time": "السبت",
        "detail": "تم الدخول لحسابك من iPhone 15 • الرياض",
        "height": 72
      }
    ]
  }
] as const;

export function NotificationsDarkScreen({ locale = "en", trackingHref, ratingHref }: { locale?: "ar" | "en"; trackingHref?: string; ratingHref?: string } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArDiscoveryGlyph : DiscoveryGlyph;
  const tracking = ar ? trackingHref : "/en/dark/orders/258741/tracking";
  const rating = ar ? ratingHref : "/en/dark/orders/258741/rate";
  const tabs = <div className={styles.tabs} aria-label={ar ? "أقسام الإشعارات" : "Notification categories"}>
        {(ar ? ["الكل (٣)", "الطلبات", "العروض", "الحساب"] : ["All (3)", "Orders", "Offers", "Account"]).map((label, i) => <button key={label} type="button" aria-pressed={i === 0} disabled>{label}</button>)}
      </div>;
  return <div className={styles.screen} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme="dark">
    <header className={styles.header}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <Link href={ar ? "/ar/dark" : "/en/dark"} aria-label={ar ? "رجوع" : "Back"} className={styles.back}><Glyph name="noticeBack" /></Link>
      <h1>{ar ? "الإشعارات" : "Notifications"}</h1>
    </header>
    {ar && tabs}
    <main className={styles.content}>
      {!ar && tabs}
      {(ar ? arGroups : groups).map(({ name, cards }, group) => <section className={styles.group} key={name}>
        <h2>{name}</h2>
        {cards.map(({ icon, title, time, detail, height }) => <article className={styles.card} data-unread={group === 0} key={title} style={{ minHeight: height }}>
          {group === 0 && <span className={styles.unread} aria-label={ar ? "غير مقروء" : "Unread"} />}
          <span className={styles.icon} data-icon={icon}><Glyph name={icon} /></span>
          <div className={styles.copy}>
            <div className={styles.title}><h3>{title}</h3><span>{time}</span></div>
            <p>{detail}</p>
            {icon === "bike" && (tracking ? <Link className={styles.track} href={tracking}>{ar ? "تتبع الطلب" : "Track order"}<Glyph name="track" /></Link> : <button type="button" className={styles.track} disabled>تتبع الطلب<Glyph name="track" /></button>)}
            {icon === "tag" && <div className={styles.promo}><Image src="/bloombite/home/restaurant-ramen.png" width={64} height={48} alt="" /><small>{ar ? "كود RAMEN30 • ينتهي الليلة" : "Code RAMEN30 • Ends tonight"}</small></div>}
            {icon === "star" && (rating ? <Link className={styles.stars} href={rating} aria-label={ar ? "قيّم الطلب" : "Rate order"}>{Array.from({ length: 5 }, (_, i) => <Glyph key={i} name="rating" />)}</Link> : <span className={styles.stars} aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <Glyph key={i} name="rating" />)}</span>)}
          </div>
        </article>)}
      </section>)}
    </main>
    <div className={styles.indicator} aria-hidden="true" />
  </div>;
}

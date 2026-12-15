import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { InfoGlyph, MiniMap } from "./restaurant-info-glyph";
import { ArInfoGlyph } from "./restaurant-info-dark-ar-glyph";
import styles from "./restaurant-info.module.css";
import shared from "./restaurant.module.css";

type Locale = "ar" | "en";
const ramen = "restaurant-ramen.png";
const chicken = "kitchen-mohammad.jpg";
const gyoza = "kitchen-souad.jpg";
const photos = ["restaurant-wings.jpg", gyoza, "offer-pizza.jpg", chicken, ramen];

function Photo({ file }: { file: string }) {
  return <Image className={styles.photo} src={`/bloombite/home/${file}`} width={64} height={64} alt="" />;
}

function InfoFrame({ page, children, locale }: { page: "about" | "reviews"; children: ReactNode; locale: Locale }) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  const root = ar ? "/ar/dark/restaurant" : "/en/dark/restaurant";
  const about = page === "about";
  return <div className={styles.screen} data-page={page} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}>
    <header className={styles.header}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.headerRow}>
        <button type="button" disabled aria-label={about ? (ar ? "المفضلة" : "Favorite") : (ar ? "مشاركة" : "Share")}><Glyph name={about ? "heart" : "share"} /></button>
        <Link href={root} aria-label={ar ? "رجوع" : "Back"}><Glyph name={about ? "aboutBack" : "reviewBack"} /></Link>
        <h1>{about ? (ar ? "عن المطعم" : "About") : (ar ? "تقييمات العملاء" : "Customer reviews")}</h1>
      </div>
      <nav aria-label={ar ? "المطعم" : "Restaurant"} className={styles.tabs}>{ar ? <button type="button" disabled>قائمة الطعام</button> : <Link href={root}>Menu</Link>}
        {about ? <Link href={`${root}/reviews`}>{ar ? "التقييمات" : "Reviews"}</Link> : <span aria-current="page">{ar ? "التقييمات" : "Reviews"}</span>}
        {about ? <span aria-current="page">{ar ? "عن المطعم" : "About"}</span> : <button type="button" disabled>{ar ? "عن المطعم" : "About"}</button>}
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

const arFacts = [["clock", "ساعات العمل", "يومياً ١٢:٠٠ م – ١١:٣٠ م"], ["box", "الحد الأدنى للطلب", "٢٥ ₪"], ["bike", "التوصيل", "مجاني فوق ٥٠ ₪  •  ٢٠–٣٠ دقيقة"], ["wallet", "طرق الدفع", "كاش عند الاستلام، بطاقة"]] as const;
const arTrust = [["verified", "طلبات موثّقة"], ["hygiene", "نظافة ممتازة"], ["safe", "تغليف آمن"]] as const;

export function RestaurantAboutScreen({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <InfoFrame page="about" locale={locale}>
    <section className={styles.identity} aria-label={ar ? "تفاصيل المطعم" : "Restaurant details"}>
      <Photo file={ramen} />
      <div><div><h2>{ar ? "سامبورو رامن" : "Samboro Ramen"}</h2><span className={`${shared.openStatus} ${styles.open}`}>{ar ? "مفتوح الآن" : "Open now"}</span></div>
        <p>{ar ? "ياباني • رامن • نودلز" : "Japanese \u2022 Ramen \u2022 Noodles"}</p><span className={styles.identityScore}>{ar ? <ArInfoGlyph name="identityStar" /> : <InfoGlyph name="summaryStar" />}{ar ? "٤٫٧ (٣٫٢ ألف تقييم)" : "4.7 (3.2K reviews)"}</span></div>
    </section>
    <p className={styles.aboutCopy}>{ar ? "مطبخ ياباني عائلي بيقدّم رامن طازة بمرق مطهو على نار هادية ١٢ ساعة، وجيوزا بتنحضّر باليد كل يوم." : "A family Japanese kitchen serving fresh ramen in broth slow-cooked for 12 hours, and gyoza handmade daily."}</p>
    <dl className={styles.facts}>{(ar ? arFacts : facts).map(([icon,label,value]) => <div className={styles.fact} key={label}>
      <span><Glyph name={icon} /></span><div><dt>{label}</dt><dd>{value}</dd></div>
    </div>)}</dl>
    <section className={styles.location} aria-label={ar ? "الموقع" : "Location"}>
      <h2>{ar ? "الموقع" : "Location"} <Glyph name="pin" /></h2>
      <div className={styles.map} role="img" aria-label={ar ? "رسم توضيحي لموقع المطعم" : "Illustration of the restaurant location"}>{ar ? <ArInfoGlyph name="map" /> : <MiniMap />}<span><Glyph name="mapPin" /></span></div>
      <p>{ar ? "حي الرمال، شارع عمر المختار، مقابل حديقة الجندي" : "Al Rimal, Omar Al Mukhtar St., opposite Al Jundi Park"}</p>
      <div className={styles.distance}><b>{ar ? "١٫٢ كم عنك" : "1.2 km away"}</b><span>•</span><button type="button" disabled>{ar ? "افتح بالخرائط" : "Open in Maps"}</button></div>
    </section>
    <ul className={styles.trust}>{(ar ? arTrust : trust).map(([icon,label]) => <li key={icon}><Glyph name={icon} /><span>{label}</span></li>)}</ul>
    <button type="button" className={styles.primary} disabled><Glyph name="phone" />{ar ? "اتصل بالمطعم" : "Call restaurant"}</button>
    <button type="button" className={styles.report} disabled><Glyph name="flag" />{ar ? "الإبلاغ عن مشكلة بالمطعم" : "Report an issue with the restaurant"}</button>
  </InfoFrame>;
}

const scores = [[5,82,123],[4,10,15],[3,5,7.5],[2,2,5],[1,1,5]] as const;
const highlights = [["Delicious food","1.2K"],["Great packaging","435"],["Fast delivery","754"],["High quality","234"]] as const;
const reviews = [
  { name: "Ahmad M.", time: "2 days ago", count: 24, dish: "Grilled Chicken Ramen", body: "The ramen was delicious, arrived hot and the packaging was great. Will definitely order again.", photos: [chicken, gyoza], stars: 5 },
  { name: "Sara A.", time: "3 days ago", count: 22, dish: "Spicy Miso Ramen", body: "Great flavor and good portion, wish you'd add more sauce options.", reply: "Thanks Sara! We're adding new sauces next week.", stars: 4 },
] as const;

function Stars({ count = 5, small = false, locale = "en" }: { count?: number; small?: boolean; locale?: Locale }) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <span role="img" aria-label={ar ? `${count} من 5 نجوم` : `${count} out of 5 stars`} className={styles.stars}>{Array.from({ length: 5 }, (_, i) => <span key={i} data-empty={i >= count}><Glyph name={small ? "smallStar" : "star"} /></span>)}</span>;
}

const arReviews = [{"name": "أحمد م.", "time": "منذ يومين", "count": 24, "dish": "رامن الدجاج المشوي", "body": "الرامن لذيذ جداً، وصل سخن والتغليف ممتاز. أكيد رح أطلب مرة ثانية.", "photos": ["kitchen-mohammad.jpg", "kitchen-souad.jpg"], "stars": 5}, {"name": "سارة ع.", "time": "منذ 3 أيام", "count": 22, "dish": "رامن ميسو الحار", "body": "النكهة رائعة والكمية مناسبة، بتمنى تضيفوا خيارات أكثر للصوص.", "reply": "شكراً سارة! رح نضيف صوصات جديدة الأسبوع الجاي.", "stars": 4}] as const;
const arHighlights = [["طعام لذيذ", "1,2 ألف"], ["تغليف ممتاز", "435"], ["توصيل سريع", "754"], ["جودة عالية", "234"]] as const;

export function RestaurantReviewsScreen({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <InfoFrame page="reviews" locale={locale}>
    <section className={styles.scoreCard} aria-label={ar ? "ملخص التقييمات" : "Rating summary"}>
      <div><strong>4,7</strong><Stars locale={locale} /><p>{ar ? "3,2 ألف تقييم" : "3.2K reviews"}</p></div>
      <ol>{scores.map(([stars,percent,width]) => <li key={stars}>
        <b>{stars}</b><Glyph name="summaryStar" /><span className={styles.bar}><i style={{ width: `${width / 144 * 100}%` }} /></span><span>{percent}{ar ? "٪" : "%"}</span>
      </li>)}</ol>
    </section>
    <section className={styles.highlights}><h2>{ar ? "شو عجب الزبائن؟" : "What customers loved"}</h2><div>{(ar ? arHighlights : highlights).map(([label,n]) => <span key={label}><Glyph name="check" />{label}<small>{n}</small></span>)}</div></section>
    <section className={styles.gallery}><div className={styles.sectionTitle}><h2>{ar ? "صور الزبائن" : "Customer photos"}</h2><button type="button" disabled>{ar ? "عرض الكل" : "See all"}</button></div>
      <div>{photos.map((file,i) => i === 4 ? <span key={file} className={styles.morePhotos}><Photo file={file} /><b>+44</b></span> : <Photo key={file} file={file} />)}</div>
    </section>
    <div className={`${styles.sectionTitle} ${styles.reviewTitle}`}><h2>{ar ? "آراء العملاء" : "Customer reviews"}</h2><button type="button" disabled><Glyph name="sort" />{ar ? "الأحدث أولاً" : "Newest first"}<Glyph name="down" /></button></div>
    <div className={styles.filters} aria-label={ar ? "تصفية التقييمات" : "Review filters"} tabIndex={0}>
      <button type="button" aria-pressed="true" disabled>{ar ? "الكل" : "All"}</button><button type="button" disabled><Glyph name="image" />{ar ? "مع صور" : "With photos"}</button>
      <button type="button" disabled><Glyph name="chipStar" />{ar ? "5 نجوم" : "5 stars"}</button><button type="button" disabled><Glyph name="chipStar" />{ar ? "4 نجوم" : "4 stars"}</button><button type="button" disabled>{ar ? "الأقل تقييماً" : "Lowest rated"}</button>
    </div>
    {(ar ? arReviews : reviews).map((review,i) => <article key={review.name} className={styles.review}>
      <header><span className={styles.avatar} data-alt={i > 0}>{review.name[0]}</span><div>
        <div><h3>{review.name}</h3><span className={styles.verified}><Glyph name="verifiedSmall" />{ar ? "طلب موثّق" : "Verified order"}</span></div>
        <div><Stars count={review.stars} small locale={locale} /><span>{review.time}</span></div>
      </div></header>
      <p>{review.body}</p>
      {"photos" in review && <div className={styles.reviewPhotos}>{review.photos.map(file => <Photo file={file} key={file} />)}</div>}
      {"reply" in review && <div className={styles.reply}><strong><Glyph name="store" />{ar ? "رد المطعم" : "Restaurant reply"}</strong><p>{review.reply}</p></div>}
      <footer><span>{ar ? "الوجبة:" : "Meal:"} <strong>{review.dish}</strong></span><button type="button" disabled><Glyph name="thumb" />{ar ? "مفيد" : "Helpful"} ({review.count})</button></footer>
    </article>)}
    <button type="button" className={styles.primary} disabled>{ar ? "عرض جميع التقييمات" : "See all reviews"}</button>
    <p className={styles.trustNote}><Glyph name="trust" />{ar ? "التقييم متاح فقط للزبائن اللي استلموا طلبهم، عشان تكون كل التقييمات حقيقية." : "Only customers who received their order can review, so all reviews are real."}</p>
  </InfoFrame>;
}

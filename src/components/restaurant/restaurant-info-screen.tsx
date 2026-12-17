import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { InfoGlyph, MiniMap } from "./restaurant-info-glyph";
import { ArInfoGlyph } from "./restaurant-info-dark-ar-glyph";
import styles from "./restaurant-info.module.css";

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
  const tabs = [
    { id: "menu", label: ar ? "قائمة الطعام" : "Menu", href: root },
    { id: "reviews", label: ar ? "التقييمات" : "Reviews", href: `${root}/reviews` },
    { id: "about", label: ar ? "عن المطعم" : "About", href: `${root}/about` },
  ];
  return <div className={styles.screen} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}>
    <header className={styles.header}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.headerRow}>
        <Link href={root} aria-label={ar ? "رجوع إلى القائمة" : "Back to menu"}><Glyph name={about ? "aboutBack" : "reviewBack"} /></Link>
        <h1>{about ? (ar ? "عن المطعم" : "About the restaurant") : (ar ? "تقييمات تجريبية" : "Sample reviews")}</h1>
      </div>
      <nav aria-label={ar ? "أقسام المطعم" : "Restaurant sections"} className={styles.tabs}>
        {tabs.map(({ id, label, href }) => page === id ? <span key={id} aria-current="page">{label}</span> : <Link key={id} href={href}>{label}</Link>)}
      </nav>
    </header>
    <main className={styles.main} tabIndex={0}>{children}</main>
    <div className={styles.indicator} aria-hidden="true" />
  </div>;
}

const facts = [
  ["clock", "Opening hours", "Daily 12:00 PM to 11:30 PM"], ["box", "Minimum order", "₪25"],
  ["bike", "Delivery estimate", "20 to 30 min"], ["wallet", "Payment methods", "Cash on delivery, card"],
] as const;
const arFacts = [
  ["clock", "ساعات العمل", "يوميًا من ١٢ ظهرًا إلى ١١:٣٠ مساءً"], ["box", "الحد الأدنى للطلب", "٢٥ ₪"],
  ["bike", "وقت التوصيل", "من ٢٠ إلى ٣٠ دقيقة"], ["wallet", "طرق الدفع", "نقدًا عند الاستلام أو بطاقة"],
] as const;

export function RestaurantAboutScreen({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <InfoFrame page="about" locale={locale}>
    <div className={styles.body}>
      <section className={styles.identity} aria-label={ar ? "تفاصيل المطعم" : "Restaurant details"}>
        <Photo file={ramen} />
        <div><h2>{ar ? "سامبورو رامن" : "Samboro Ramen"}</h2><p>{ar ? "ياباني · رامن · نودلز" : "Japanese · Ramen · Noodles"}</p></div>
      </section>
      <p className={styles.notice}>{ar ? "هذا مطعم تجريبي. الدوام والتوصيل والموقع أمثلة، ومش معلومات مباشرة." : "This is a demo restaurant. The hours, delivery and location are examples, not live information."}</p>
      <div className={styles.detailGrid}>
        <section className={styles.panel} aria-labelledby="example-restaurant-facts">
          <h2 id="example-restaurant-facts">{ar ? "تفاصيل تجريبية" : "Sample restaurant details"}</h2>
          <dl className={styles.facts}>{(ar ? arFacts : facts).map(([icon, label, value]) => <div className={styles.fact} key={icon}>
            <dt><span aria-hidden="true"><Glyph name={icon} /></span>{label}</dt><dd>{value}</dd>
          </div>)}</dl>
        </section>
        <section className={styles.panel} aria-labelledby="example-restaurant-location">
          <h2 id="example-restaurant-location">{ar ? "موقع تجريبي" : "Sample location"} <Glyph name="pin" /></h2>
          <div className={styles.map} role="img" aria-label={ar ? "خريطة توضيحية لموقع خيالي" : "Illustration of a fictional location"}>{ar ? <ArInfoGlyph name="map" /> : <MiniMap />}<span><Glyph name="mapPin" /></span></div>
          <p>{ar ? "حي المثال · شارع ألف" : "Example District · Sample Street"}</p>
        </section>
      </div>
    </div>
  </InfoFrame>;
}

const scores = [[5, 82], [4, 10], [3, 5], [2, 2], [1, 1]] as const;
const highlights = ["Delicious food", "Great packaging", "Fast delivery", "High quality"] as const;
const arHighlights = ["طعام لذيذ", "تغليف ممتاز", "توصيل سريع", "جودة عالية"] as const;
const reviews = [
  { name: "Ahmad M.", dish: "Chicken Ramen", body: "The ramen was delicious, arrived hot and the packaging was great.", photos: [chicken, gyoza], stars: 5 },
  { name: "Sara A.", dish: "Spicy Miso Ramen", body: "Great flavor and a good portion. I’d like more sauce options.", reply: "Thanks for the suggestion, Sara!", stars: 4 },
] as const;
const arReviews = [
  { name: "أحمد م.", dish: "رامن الدجاج", body: "الرامن كان لذيذ ووصل سخن، والتغليف ممتاز.", photos: [chicken, gyoza], stars: 5 },
  { name: "سارة ع.", dish: "رامن ميسو الحار", body: "النكهة زاكية والكمية منيحة. بتمنى تضيفوا خيارات أكثر للصوص.", reply: "شكرًا على اقتراحك يا سارة!", stars: 4 },
] as const;

function Stars({ count, locale }: { count: number; locale: Locale }) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <span role="img" aria-label={ar ? `${count} من 5 نجوم` : `${count} out of 5 stars`} className={styles.stars}>
    {Array.from({ length: 5 }, (_, i) => <span key={i} data-empty={i >= count}><Glyph name="smallStar" /></span>)}
  </span>;
}

export function RestaurantReviewsScreen({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? ArInfoGlyph : InfoGlyph;
  return <InfoFrame page="reviews" locale={locale}>
    <div className={styles.body}>
      <p className={styles.notice}>{ar ? "التقييمات والصور والأسماء أمثلة. ما في طلبات حقيقية أو تقييمات موثّقة." : "These ratings, photos and names are examples. They don’t come from real orders or verified reviews."}</p>
      <div className={styles.detailGrid}>
        <div className={styles.column}>
          <section className={styles.panel} aria-labelledby="sample-rating-title">
            <h2 id="sample-rating-title">{ar ? "ملخص تجريبي للتقييمات" : "Sample rating breakdown"}</h2>
            <div className={styles.scoreCard}>
              <div><strong><bdi>{ar ? "٤٫٧" : "4.7"}</bdi></strong><p>{ar ? "من ٥" : "out of 5"}</p></div>
              <ol>{scores.map(([stars, percent]) => <li key={stars}>
                <b>{stars}</b><Glyph name="summaryStar" /><span aria-hidden="true" className={styles.bar}><i style={{ width: `${percent}%` }} /></span><bdi>{percent}%</bdi>
              </li>)}</ol>
            </div>
            <ul className={styles.highlights}>{(ar ? arHighlights : highlights).map((label) => <li key={label}>{label}</li>)}</ul>
          </section>
          <section className={styles.panel} aria-labelledby="sample-gallery-title">
            <h2 id="sample-gallery-title">{ar ? "صور تجريبية" : "Sample photos"}</h2>
            <div className={styles.photos}>{photos.map((file) => <Photo key={file} file={file} />)}</div>
          </section>
        </div>
        <section className={styles.column} aria-labelledby="sample-comments-title">
          <h2 id="sample-comments-title">{ar ? "أمثلة على التعليقات" : "Example comments"}</h2>
          {(ar ? arReviews : reviews).map((review) => <article key={review.name} className={styles.review}>
            <header><span aria-hidden="true" className={styles.avatar}>{review.name[0]}</span><div><h3>{review.name}</h3><Stars count={review.stars} locale={locale} /></div></header>
            <p>{review.body}</p>
            {"photos" in review && <div className={styles.photos}>{review.photos.map((file) => <Photo file={file} key={file} />)}</div>}
            {"reply" in review && <div className={styles.reply}><strong>{ar ? "مثال على رد المطعم" : "Example restaurant reply"}</strong><p>{review.reply}</p></div>}
            <footer>{ar ? "الوجبة:" : "Meal:"} <strong>{review.dish}</strong></footer>
          </article>)}
        </section>
      </div>
    </div>
  </InfoFrame>;
}

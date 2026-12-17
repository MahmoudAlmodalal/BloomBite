import Image from "next/image";
import Link from "next/link";
import styles from "./intro-slide.module.css";

const steps = ["restaurants", "customize", "delivery"] as const;
const content = {
  en: {
    headings: ["Find something you’d like to eat", "Make it yours", "Preview delivery"],
    descriptions: ["Browse sample restaurants and dishes in the BloomBite menu.", "Try choosing ingredients and add-ons on a sample dish, then see it in your cart.", "Explore a sample delivery address and see what order tracking looks like. No real order is sent."],
    skip: "Skip", next: "Next", back: "Previous", start: "Start demo",
  },
  ar: {
    headings: ["اختار الأكل اللي بتحبّه", "وجبتك على كيفك", "شوف كيف بيكون التوصيل"],
    descriptions: ["تصفّح أمثلة على المطاعم والأطباق بقائمة BloomBite.", "جرّب تختار المكوّنات والإضافات لطبق تجريبي، وشوفه بالسلة.", "شوف مثال على عنوان التوصيل وتتبّع الطلب. ما رح ينبعت أي طلب حقيقي."],
    skip: "تخطّي", next: "التالي", back: "السابق", start: "ابدأ العرض التجريبي",
  },
};

export function IntroSlide({ slide, locale, theme }: { slide: typeof steps[number]; locale: "ar" | "en"; theme: "light" | "dark" }) {
  const index = steps.indexOf(slide);
  const copy = content[locale];
  const root = `/${locale}${theme === "dark" ? "/dark" : ""}`;
  const location = `${root}/location`;
  const next = steps[index + 1];
  const previous = steps[index - 1];
  const step = locale === "ar" ? `الخطوة ${new Intl.NumberFormat("ar-PS-u-nu-arab").format(index + 1)} من ٣` : `Step ${index + 1} of 3`;

  return (
    <main className={styles.slide} data-step={index + 1} data-theme={theme} lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
      <div className={styles.visual}>
        <Image src={`/bloombite/onboarding/${slide}.jpg`} alt="" fill priority sizes="(min-width: 768px) 56vw, 100vw" />
        <header className={styles.header}>
          <div className={styles.progress}>
            <span>{step}</span>
            <div className={styles.bars} aria-hidden="true">{steps.map((item, i) => <span key={item} data-filled={i <= index} />)}</div>
          </div>
          <Link className={styles.skip} href={location}>{copy.skip}</Link>
        </header>
      </div>
      <section className={styles.panel}>
        <div className={styles.copy}>
          <h1>{copy.headings[index]}</h1>
          <p>{copy.descriptions[index]}</p>
          <div className={styles.actions}>
            {previous && <Link className={styles.previous} href={`${root}/onboarding/${previous}`}>{copy.back}</Link>}
            <Link className={styles.primary} href={next ? `${root}/onboarding/${next}` : location}>{next ? copy.next : copy.start}</Link>
          </div>
        </div>
      </section>
    </main>
  );
}

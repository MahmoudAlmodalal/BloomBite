import Image from "next/image";
import Link from "next/link";
import { ResultsGlyph } from "../search/results-glyph";
import styles from "./demo-tracking.module.css";

export function DemoTrackingScreen({ locale = "en", theme = "light" }: { locale?: "en" | "ar"; theme?: "light" | "dark" }) {
  const ar = locale === "ar";
  const root = ar ? "/ar/dark" : theme === "dark" ? "/en/dark" : "/en";
  const detail = `${root}/orders/258741`;
  const stages = ar ? ["تم الطلب", "التحضير", "في الطريق", "التوصيل"] : ["Ordered", "Preparing", "On the way", "Delivered"];
  return (
    <main className={styles.screen} lang={locale} dir={ar ? "rtl" : "ltr"} data-theme={theme}>
      <header className={styles.header}>
        <Link href={detail} className={styles.back} aria-label={ar ? "رجوع" : "Back"}><ResultsGlyph name="back" /></Link>
        <div><h1>{ar ? "معاينة التتبّع" : "Tracking preview"}</h1><p>{ar ? "طلب تجريبي" : "Sample order"} <bdi>#258741</bdi></p></div>
      </header>
      <p className={styles.notice}>{ar ? "هذه معاينة ثابتة، بدون توصيل حقيقي أو موقع مباشر أو اتصال بمندوب." : "This is a static preview. There is no real delivery, live location, or driver contact."}</p>
      <div className={styles.layout}>
        <figure className={styles.map}>
          <Image
            className={styles.mapArt}
            src={ar ? "/bloombite/orders/dark-ar-tracking-map.svg" : "/bloombite/orders/dark-tracking-map.svg"}
            alt=""
            width={390}
            height={520}
            unoptimized
          />
          <figcaption>{ar ? "مسار توضيحي، وليس موقعاً مباشراً" : "Example route, not a live location"}</figcaption>
        </figure>
        <section className={styles.panel}>
          <h2>{ar ? "مثال على مراحل التوصيل" : "Example delivery stages"}</h2>
          <ol className={styles.stages}>{stages.map((stage, i) => <li key={stage}><span aria-hidden="true">{i + 1}</span>{stage}</li>)}</ol>
          <Link className={styles.details} href={detail}>{ar ? "تفاصيل الطلب التجريبي" : "Sample order details"}</Link>
        </section>
      </div>
    </main>
  );
}

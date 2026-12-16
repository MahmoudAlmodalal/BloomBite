import Image from "next/image";
import Link from "next/link";
import { demoAddresses } from "@/lib/demo-addresses";
import { ResultsGlyph } from "../search/results-glyph";
import styles from "./demo-order-details.module.css";

const orderItems = [
  { id: "pizza", image: "/bloombite/search/napoli.jpg", price: 22, en: ["Margherita Pizza", "Medium · Classic crust"], ar: ["بيتزا مارغريتا", "وسط · عجينة تقليدية"] },
  { id: "pasta", image: "/bloombite/account/pasta-alfredo.jpg", price: 25, en: ["Pasta Alfredo", "Regular size"], ar: ["باستا ألفريدو", "حجم عادي"] },
] as const;
const summary = [
  { id: "subtotal", en: "Subtotal", ar: "المجموع الفرعي", value: 47 },
  { id: "delivery", en: "Delivery fee", ar: "رسوم التوصيل", value: 10 },
  { id: "discount", en: "Demo discount", ar: "خصم تجريبي", value: -5 },
  { id: "total", en: "Demo total", ar: "الإجمالي التجريبي", value: 52 },
] as const;

function Money({ value }: { value: number }) {
  return <bdi className={styles.money} dir="ltr" data-negative={value < 0}>{value < 0 ? "−" : ""}₪{Math.abs(value).toFixed(2)}</bdi>;
}

export function DemoOrderDetails({ locale = "en", theme = "light" }: { locale?: "en" | "ar"; theme?: "light" | "dark" }) {
  const ar = locale === "ar";
  const root = ar ? "/ar/dark" : theme === "dark" ? "/en/dark" : "/en";
  const detail = `${root}/orders/258741`;
  const address = demoAddresses[locale][0];
  return <main className={styles.screen} data-theme={theme} lang={locale} dir={ar ? "rtl" : "ltr"}>
    <div className={styles.frame}>
      <header className={styles.header}>
        <Link href={`${root}/orders`} className={styles.back} aria-label={ar ? "رجوع" : "Back"}><ResultsGlyph name="back" /></Link>
        <div><h1>{ar ? "تفاصيل الطلب" : "Order details"}</h1><p>{ar ? "طلب تجريبي" : "Sample order"} <bdi dir="ltr">#258741</bdi></p></div>
      </header>
      <section className={`${styles.card} ${styles.banner}`} aria-labelledby="order-example-status">
        <div><h2 id="order-example-status">{ar ? "حالة تجريبية: في الطريق" : "Example status: on the way"}</h2>
          <p>{ar ? "لا يوجد توصيل حقيقي" : "No real delivery"}</p>
        </div>
        <Link className={styles.action} href={`${detail}/tracking`}>{ar ? "معاينة التتبّع" : "Tracking preview"}</Link>
      </section>
      <div className={styles.layout}>
        <div className={styles.stack}>
          <section className={styles.card} aria-labelledby="order-example-items">
            <h2 id="order-example-items">{ar ? "الأصناف (2)" : "Items (2)"}</h2>
            <p>{ar ? "مطعم إيطاليانو · مطعم تجريبي" : "Italiano Restaurant · Demo restaurant"}</p>
            {orderItems.map((item) => <article className={styles.item} key={item.id}>
              <Image src={item.image} alt="" width={56} height={56} className={styles.photo} />
              <div className={styles.itemCopy}><h3>{item[locale][0]}</h3><p>{item[locale][1]}</p></div>
              <div className={styles.itemPrice}><Money value={item.price} /><small><bdi dir="ltr">×1</bdi></small></div>
            </article>)}
          </section>
          <section className={styles.card} aria-labelledby="order-example-delivery">
            <h2 id="order-example-delivery">{ar ? "معلومات تجريبية" : "Sample delivery details"}</h2>
            <dl className={styles.metadata}>
              <div><dt>{ar ? "عنوان تجريبي" : "Sample address"}</dt><dd>{address[0]} · {address[1]}</dd></div>
              <div><dt>{ar ? "طريقة الدفع" : "Payment method"}</dt><dd>{ar ? "بطاقة بنكية تجريبية" : "Sample bank card"}</dd></div>
            </dl>
          </section>
        </div>
        <div className={styles.stack}>
          <section className={styles.card} aria-labelledby="order-example-summary">
            <h2 id="order-example-summary">{ar ? "ملخص دفع تجريبي" : "Sample payment summary"}</h2>
            <dl className={styles.summary}>{summary.map((row) => <div key={row.id} data-total={row.id === "total" || undefined}>
              <dt>{row[locale]}</dt><dd><Money value={row.value} /></dd>
            </div>)}</dl>
            <p>{ar ? "هذا المثال لا يخصم أي مبلغ." : "This example doesn’t charge anything."}</p>
          </section>
          <nav className={styles.actions} aria-label={ar ? "روابط الطلب التجريبي" : "Sample order links"}>
            <Link className={styles.action} href={`${root}/cart`}>{ar ? "عرض السلة التجريبية" : "View demo cart"}</Link>
            <Link className={styles.action} href={`${root}/account/help?from=sample-order`}>{ar ? "مركز المساعدة" : "Help center"}</Link>
          </nav>
        </div>
      </div>
    </div>
  </main>;
}

import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { PaymentFailedGlyph } from "./payment-failed-glyph";

export function PaymentFailedScreen({ locale = "ar" }: { locale?: "ar" | "en" }) {
  const en = locale === "en";
  return <StatusScreen variant="payment-failed" title={en ? "Payment" : "الدفع"} locale={locale} backHref={en ? "/en/checkout" : "/checkout"} backIcon={<PaymentFailedGlyph name="back" />} visual={<PaymentFailedGlyph name="alert" />}
    heading={en ? "Payment failed" : "تعذّر إتمام الدفع"} description={en ? "No amount was charged to your card. Try another card or choose cash on delivery." : "ما تم خصم أي مبلغ من بطاقتك. جرّب بطاقة ثانية أو اختر الدفع عند الاستلام."} contentId="payment-failed"
    footer={<Link className={styles.bottomAction} href={en ? "/en/checkout" : "/checkout"} aria-describedby="demo-payment-failed-note">{en ? "Try again" : "حاول مرة أخرى"}</Link>}>
    <span className="sr-only" id="demo-payment-failed-note">{en ? "This is a demo payment-failure state; no payment started." : "هذا عرض تجريبي لحالة فشل الدفع، ولم تبدأ أي عملية دفع."}</span>
    <button type="button" className={styles.changeMethod} disabled>{en ? "Change payment method" : "تغيير طريقة الدفع"}</button>
  </StatusScreen>;
}

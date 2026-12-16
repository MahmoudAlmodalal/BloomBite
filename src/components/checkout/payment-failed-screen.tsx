import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { CheckoutDarkArGlyph } from "./checkout-dark-ar-glyph";
import { PaymentFailedGlyph } from "./payment-failed-glyph";

export function PaymentFailedScreen({ locale = "ar", theme = "light" }: { theme?: "light" | "dark"; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const arDark = !en && theme === "dark";
  const checkout = en ? (theme === "dark" ? "/en/dark/checkout" : "/en/checkout") : arDark ? "/ar/dark/checkout" : "/checkout";
  const Glyph = arDark ? CheckoutDarkArGlyph : PaymentFailedGlyph;
  return <StatusScreen variant="payment-failed" title={en ? "Payment" : "الدفع"} locale={locale} theme={theme} backHref={checkout} backIcon={<Glyph name="back" />} visual={<Glyph name="alert" />}
    heading={en ? "Payment failed" : "تعذّر إتمام الدفع"} description={en ? "This is a simulated failure. No charge was made. Go back to choose a different payment method." : "هذه محاكاة لتعذّر الدفع. لم يُخصم أي مبلغ. ارجع لاختيار طريقة دفع أخرى."} contentId="payment-failed"
    footer={<Link className={styles.bottomAction} href={checkout}>{en ? "Try again" : "حاول مرة أخرى"}</Link>}>
    <Link href={`${checkout}#payment-method`} className={styles.changeMethod}>{en ? "Change payment method" : "تغيير طريقة الدفع"}</Link>
  </StatusScreen>;
}

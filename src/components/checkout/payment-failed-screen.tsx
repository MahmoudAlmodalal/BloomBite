import Link from "next/link";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { PaymentFailedGlyph } from "./payment-failed-glyph";

export function PaymentFailedScreen() {
  return <StatusScreen variant="payment-failed" title="الدفع" backHref="/checkout" backIcon={<PaymentFailedGlyph name="back" />} visual={<PaymentFailedGlyph name="alert" />}
    heading="تعذّر إتمام الدفع" description="ما تم خصم أي مبلغ من بطاقتك. جرّب بطاقة ثانية أو اختر الدفع عند الاستلام." contentId="payment-failed"
    footer={<Link className={styles.bottomAction} href="/checkout" aria-describedby="demo-payment-failed-note">حاول مرة أخرى</Link>}>
    <span className="sr-only" id="demo-payment-failed-note">هذا عرض تجريبي لحالة فشل الدفع، ولم تبدأ أي عملية دفع.</span>
    <button type="button" className={styles.changeMethod} disabled>تغيير طريقة الدفع</button>
  </StatusScreen>;
}

import Link from "next/link";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { DarkArOrdersGlyph } from "./dark-ar-orders-glyph";
import { DarkOrdersGlyph } from "./dark-orders-glyph";

export function DarkOrdersEmptyScreen({ locale = "en", accountHref }: { locale?: "ar" | "en"; accountHref?: string } = {}) {
  const ar = locale === "ar";
  const Glyph = ar ? DarkArOrdersGlyph : DarkOrdersGlyph;
  const root = ar ? "/ar/dark" : "/en/dark";
  return <StatusScreen variant="empty-orders" theme="dark" locale={locale} title={ar ? "الطلبات" : "Orders"} backHref={`${root}/orders`} backIcon={<Glyph name="back"/>} visual={<Glyph name="receipt"/>} heading={ar ? "لا توجد طلبات بعد" : "No orders yet"} description={ar ? "أول طلب إلك بستنّاك! اطلب الآن وتابع حالة طلبك خطوة بخطوة من هون." : "Your first order is waiting! Order now and track it step by step here."} footer={<CartAwareHomeNav locale={locale} theme="dark" active="orders" ordersHref={`${root}/orders`} accountHref={ar ? accountHref : "/en/dark/account"} homeHref={root} cartHref={`${root}/cart`}/>}>
      <Link className={styles.emptyCta} href={root}>{ar ? "اطلب الآن" : "Order now"}</Link>
  </StatusScreen>;
}

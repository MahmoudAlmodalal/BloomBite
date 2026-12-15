import Link from "next/link";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { StatusScreen } from "../status/status-screen";
import styles from "../status/status.module.css";
import { DarkOrdersGlyph as Glyph } from "./dark-orders-glyph";

export function DarkOrdersEmptyScreen() {
  return <StatusScreen variant="empty-orders" theme="dark" locale="en" title="Orders" backHref="/en/dark/orders" backIcon={<Glyph name="back"/>} visual={<Glyph name="receipt"/>} heading="No orders yet" description="Your first order is waiting! Order now and track it step by step here." footer={<CartAwareHomeNav locale="en" theme="dark" active="orders" ordersHref="/en/dark/orders" accountHref="/en/dark/account" homeHref="/en/dark" cartHref="/en/dark/cart"/>}>
      <Link className={styles.emptyCta} href="/en/dark">Order now</Link>
  </StatusScreen>;
}

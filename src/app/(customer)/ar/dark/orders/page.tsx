import type { Metadata } from "next";
import { LiveOrdersScreen } from "@/components/orders/live-orders-screen";

export const metadata: Metadata = { title: "BloomBite | الطلبات" };

export default function DarkArabicOrdersPage() {
  return <LiveOrdersScreen locale="ar" theme="dark" />;
}

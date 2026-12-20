import type { Metadata } from "next";
import { LiveOrdersScreen } from "@/components/orders/live-orders-screen";

export const metadata: Metadata = { title: "BloomBite | Orders" };

export default function DarkEnglishOrdersPage() {
  return <LiveOrdersScreen locale="en" theme="dark" />;
}

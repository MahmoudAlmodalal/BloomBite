import type { Metadata } from "next";
import { OrdersScreen } from "@/components/orders/orders-screen";

export const metadata: Metadata = { title: "BloomBite | Orders" };

export default function EnglishOrdersPage() {
  return <OrdersScreen />;
}

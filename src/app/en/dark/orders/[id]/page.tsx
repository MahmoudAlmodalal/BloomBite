import type { Metadata } from "next";
import { LiveOrderDetail } from "@/components/orders/live-order-detail";

export const metadata: Metadata = { title: "BloomBite | Order details" };

export default async function DarkEnglishOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LiveOrderDetail orderId={id} locale="en" theme="dark" />;
}

import type { Metadata } from "next";
import { LiveOrderDetail } from "@/components/orders/live-order-detail";

export const metadata: Metadata = { title: "BloomBite | تفاصيل الطلب" };

export default async function DarkArabicOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LiveOrderDetail orderId={id} locale="ar" theme="dark" />;
}

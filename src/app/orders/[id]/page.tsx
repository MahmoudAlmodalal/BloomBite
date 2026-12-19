import type { Metadata } from "next";
import { OrderDetailPage } from "@/components/orders/order-detail-page";

export const metadata: Metadata = { title: "BloomBite | تفاصيل الطلب" };

export default function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <OrderDetailPage params={params} locale="ar" theme="light" />;
}

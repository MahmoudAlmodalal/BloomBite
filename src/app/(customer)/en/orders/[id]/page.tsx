import type { Metadata } from "next";
import { OrderDetailPage } from "@/components/orders/order-detail-page";

export const metadata: Metadata = { title: "BloomBite | Order details" };

export default function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <OrderDetailPage params={params} locale="en" theme="light" />;
}

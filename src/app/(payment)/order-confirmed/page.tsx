import type { Metadata } from "next";
import { ConfirmationScreen } from "@/components/checkout/confirmation-screen";

export const metadata: Metadata = { title: "BloomBite | تأكيد الطلب" };

export default function OrderConfirmedPage() {
  return <ConfirmationScreen />;
}

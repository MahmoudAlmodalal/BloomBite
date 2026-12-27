import type { Metadata } from "next";
import { ConfirmationScreen } from "@/components/checkout/confirmation-screen";

export const metadata: Metadata = { title: "BloomBite | Order confirmation" };

export default function EnglishOrderConfirmedPage() {
  return <ConfirmationScreen locale="en" />;
}

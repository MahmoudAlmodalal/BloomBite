import type { Metadata } from "next";
import { CheckoutScreen } from "@/components/checkout/checkout-screen";

export const metadata: Metadata = { title: "BloomBite | Demo checkout" };

export default function EnglishCheckoutPage() {
  return <CheckoutScreen locale="en" confirmedHref="/en/order-confirmed" failedHref="/en/checkout/payment-failed" />;
}

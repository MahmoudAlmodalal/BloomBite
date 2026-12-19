import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { LiveCheckout } from "@/components/checkout/live-checkout";

export const metadata: Metadata = { title: "BloomBite | Checkout" };

export default function EnglishCheckoutPage() {
  return <IdentityPage><LiveCheckout locale="en" confirmedHref="/en/order-confirmed" failedHref="/en/checkout/payment-failed" /></IdentityPage>;
}

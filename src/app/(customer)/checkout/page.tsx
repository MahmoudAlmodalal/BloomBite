import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { LiveCheckout } from "@/components/checkout/live-checkout";

export const metadata: Metadata = { title: "BloomBite | Checkout" };

export default function CheckoutPage() {
  return <IdentityPage><LiveCheckout confirmedHref="/order-confirmed" failedHref="/checkout/payment-failed" /></IdentityPage>;
}

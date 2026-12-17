import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { CheckoutScreen } from "@/components/checkout/checkout-screen";

export const metadata: Metadata = { title: "BloomBite | Demo checkout" };

export default function CheckoutPage() {
  return <IdentityPage><CheckoutScreen confirmedHref="/order-confirmed" failedHref="/checkout/payment-failed" /></IdentityPage>;
}

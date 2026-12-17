import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { CheckoutScreen } from "@/components/checkout/checkout-screen";

export const metadata: Metadata = { title: "BloomBite | Demo checkout" };
export default function DarkCheckout() { return <IdentityPage><CheckoutScreen locale="en" theme="dark" confirmedHref="/en/dark/order-confirmed" failedHref="/en/dark/checkout/payment-failed" /></IdentityPage>; }

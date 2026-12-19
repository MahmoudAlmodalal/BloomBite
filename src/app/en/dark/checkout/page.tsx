import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { LiveCheckout } from "@/components/checkout/live-checkout";

export const metadata: Metadata = { title: "BloomBite | Checkout" };
export default function DarkCheckout() { return <IdentityPage><LiveCheckout locale="en" theme="dark" confirmedHref="/en/dark/order-confirmed" failedHref="/en/dark/checkout/payment-failed" /></IdentityPage>; }

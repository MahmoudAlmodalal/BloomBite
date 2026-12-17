import IdentityPage from "@/components/identity/page";
import type { Metadata } from "next";
import { PaymentFailedScreen } from "@/components/checkout/payment-failed-screen";

export const metadata: Metadata = { title: "BloomBite | Demo payment failed" };
export default function DarkPaymentFailed() { return <IdentityPage><PaymentFailedScreen locale="en" theme="dark" /></IdentityPage>; }

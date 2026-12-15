import type { Metadata } from "next";
import { EnglishCouponsScreen } from "@/components/checkout/english-coupons-screen";

export const metadata: Metadata = { title: "BloomBite | Offers & coupons" };

export default function EnglishCouponsPage() {
  return <EnglishCouponsScreen />;
}

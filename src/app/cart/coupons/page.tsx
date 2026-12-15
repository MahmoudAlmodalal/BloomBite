import type { Metadata } from "next";
import { CouponsScreen } from "@/components/checkout/coupons-screen";

export const metadata: Metadata = { title: "BloomBite | العروض والكوبونات" };

export default function CouponsPage() {
  return <CouponsScreen />;
}

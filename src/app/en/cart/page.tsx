import type { Metadata } from "next";
import { CartScreen } from "@/components/checkout/live-cart";

export const metadata: Metadata = { title: "BloomBite | Cart" };

export default function EnglishCartPage() {
  return <CartScreen locale="en" />;
}

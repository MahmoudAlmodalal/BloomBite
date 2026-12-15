import type { Metadata } from "next";
import { CartScreen } from "@/components/checkout/cart-screen";

export const metadata: Metadata = { title: "BloomBite | Cart" };

export default function EnglishCartPage() {
  return <CartScreen locale="en" checkoutHref="/en/checkout" />;
}

import type { Metadata } from "next";
import { CartScreen } from "@/components/checkout/cart-screen";

export const metadata: Metadata = { title: "BloomBite | Cart" };
export default function DarkCart() { return <CartScreen locale="en" theme="dark" checkoutHref="/en/dark/checkout" />; }

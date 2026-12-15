import type { Metadata } from "next";
import { EmptyCartScreen } from "@/components/checkout/empty-cart-screen";

export const metadata: Metadata = { title: "BloomBite | Empty cart" };
export default function DarkEmptyCart() { return <EmptyCartScreen locale="en" theme="dark" />; }

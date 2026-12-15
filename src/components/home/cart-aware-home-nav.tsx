"use client";

import { useDemoCart } from "@/lib/demo-cart";
import { HomeNav } from "./home-nav";

export function CartAwareHomeNav({ homeHref }: { homeHref?: string }) {
  const cartCount = useDemoCart().reduce((count, item) => count + item.quantity, 0);
  return <HomeNav cartCount={cartCount} cartHref="/cart" homeHref={homeHref} />;
}

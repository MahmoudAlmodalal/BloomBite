"use client";

import { useDemoCart } from "@/lib/demo-cart";
import { HomeNav } from "./home-nav";

export function CartAwareHomeNav({ homeHref, cartHref = "/cart", locale = "ar" }: { homeHref?: string; cartHref?: string; locale?: "ar" | "en" }) {
  const cartCount = useDemoCart().reduce((count, item) => count + item.quantity, 0);
  return <HomeNav cartCount={cartCount} cartHref={cartHref} homeHref={homeHref} locale={locale} />;
}

"use client";

import { useDemoCart } from "@/lib/demo-cart";
import { HomeNav } from "./home-nav";

export function CartAwareHomeNav({ homeHref, cartHref = "/cart", locale = "ar", active, ordersHref, accountHref, theme = "light" }: { homeHref?: string; active?: "home" | "cart" | "orders" | "account"; ordersHref?: string; accountHref?: string; cartHref?: string; locale?: "ar" | "en"; theme?: "light" | "dark" }) {
  const cartCount = useDemoCart(theme === "dark" ? (locale === "ar" ? "ar-dark" : "en-dark") : "default").reduce((count, item) => count + item.quantity, 0);
  return <HomeNav active={active} ordersHref={ordersHref} accountHref={accountHref} cartCount={cartCount} cartHref={cartHref} homeHref={homeHref} locale={locale} />;
}

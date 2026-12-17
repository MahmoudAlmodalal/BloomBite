"use client";

import { useEffect } from "react";
import { api, appRoot, sessionChannel, type Session } from "@/components/identity/api";
import { demoCartScope, useDemoCart } from "@/lib/demo-cart";
import { HomeNav } from "./home-nav";

export function CartAwareHomeNav({ homeHref, cartHref = "/cart", locale = "ar", active, ordersHref, accountHref, theme = "light" }: { homeHref?: string; active?: "home" | "cart" | "orders" | "account"; ordersHref?: string; accountHref?: string; cartHref?: string; locale?: "ar" | "en"; theme?: "light" | "dark" }) {
  const cartCount = useDemoCart(demoCartScope(locale, theme)).reduce((count, item) => count + item.quantity, 0);
  const root = appRoot(locale, theme);
  useEffect(() => {
    if (window.location.pathname !== (root || "/")) return;
    // Restore the signed-in home variant on a fresh visit without blocking guest browsing.
    try { if (!localStorage.getItem(sessionChannel)) return; } catch { return; }
    let current = true;
    api<Session>("auth/session").then(session => {
      const preferred = appRoot(session.language, session.theme);
      if (current && preferred !== root) window.location.replace(preferred || "/");
    }).catch(() => { /* Guests can continue browsing without an identity service. */ });
    return () => { current = false; };
  }, [root]);
  return <HomeNav active={active} ordersHref={ordersHref} accountHref={accountHref ?? root + "/account"} cartCount={cartCount} cartHref={cartHref} homeHref={homeHref} locale={locale} />;
}

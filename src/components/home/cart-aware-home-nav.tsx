"use client";

import { useEffect } from "react";
import { api, appRoot, RequestError, sessionChannel, type Session } from "@/components/identity/api";
import { isCustomerSession, loadServerCart, publishServerCart, useGuestCart, useServerCartCount } from "@/lib/live-cart";
import { HomeNav } from "./home-nav";

export function CartAwareHomeNav({ homeHref, cartHref = "/cart", locale = "ar", active, ordersHref, accountHref, theme = "light" }: { homeHref?: string; active?: "home" | "cart" | "orders" | "account"; ordersHref?: string; accountHref?: string; cartHref?: string; locale?: "ar" | "en"; theme?: "light" | "dark" }) {
  const guestCount = useGuestCart().reduce((count, item) => count + item.quantity, 0);
  const serverCount = useServerCartCount();
  const root = appRoot(locale, theme);
  useEffect(() => {
    // Restore the signed-in home variant and server cart badge without blocking guest browsing.
    try { if (!localStorage.getItem(sessionChannel)) return; } catch { return; }
    let current = true;
    api<Session>("auth/session").then(async session => {
      if (!current) return;
      const preferred = appRoot(session.language, session.theme);
      if (window.location.pathname === (root || "/") && preferred !== root) {
        window.location.replace(preferred || "/");
        return;
      }
      if (isCustomerSession(session)) {
        await loadServerCart().catch(() => { /* Keep browsing if cart fetch fails. */ });
      } else {
        publishServerCart(null);
      }
    }).catch(error => {
      if (current && error instanceof RequestError && (error.status === 401 || error.status === 403)) {
        publishServerCart(null);
      }
      /* Guests can continue browsing without an identity service. */
    });
    return () => { current = false; };
  }, [root]);
  const cartCount = serverCount ?? guestCount;
  return <HomeNav active={active} ordersHref={ordersHref} accountHref={accountHref ?? root + "/account"} cartCount={cartCount} cartHref={cartHref} homeHref={homeHref} locale={locale} />;
}

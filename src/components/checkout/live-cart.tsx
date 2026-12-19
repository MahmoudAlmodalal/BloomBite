"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { appRoot } from "@/components/identity/api";
import { subtotal, useGuestCart } from "@/lib/live-cart";
import { CartScreen as PreviewCart } from "./cart-screen";
import styles from "../catalog/catalog-menu.module.css";

type Props = {
  locale?: "ar" | "en";
  theme?: "light" | "dark";
};

function Cart({ locale = "ar", theme = "light" }: Props) {
  const root = appRoot(locale, theme);
  const en = locale === "en";
  const lines = useGuestCart();
  if (useSearchParams().get("demo") === "1") {
    return <PreviewCart locale={locale} theme={theme} checkoutHref={root + "/checkout?demo=1"} />;
  }
  const currency = lines[0]?.currency ?? "";
  return (
    <main className={styles.menu} data-theme={theme} lang={locale} dir={en ? "ltr" : "rtl"}>
      <nav className={styles.nav}>
        <Link href={root || "/"}>{en ? "Browse restaurants" : "تصفح المطاعم"}</Link>
      </nav>
      {lines.length === 0 ? (
        <h1>{en ? "Your cart is empty" : "سلتك فارغة"}</h1>
      ) : (
        <>
          <h1>{en ? "Your cart" : "سلتك"}</h1>
          <div>
            {lines.map(line => (
              <article key={line.restaurant_id + "/" + line.item_id + "/" + line.selections.map(s => `${s.group_id}:${s.choice_id}`).sort().join("/")}>
                <h2>{line.quantity} × {line.name[locale]}</h2>
                {line.choice_names.length > 0 && (
                  <p>{line.choice_names.map(name => name[locale]).join(" · ")}</p>
                )}
                <bdi dir="ltr">{line.amount} {line.currency}</bdi>
              </article>
            ))}
          </div>
          <div className={styles.row}>
            <strong>{en ? "Subtotal" : "المجموع الفرعي"}</strong>
            <output dir="ltr">{subtotal(lines)} {currency}</output>
          </div>
          <Link className={styles.buy} href={`${root}/sign-in?returnTo=${encodeURIComponent("/cart")}`}>
            {en ? "Sign in to checkout" : "سجّل الدخول للدفع"}
          </Link>
        </>
      )}
    </main>
  );
}

export function CartScreen(props: Props) {
  return <Suspense><Cart {...props} /></Suspense>;
}

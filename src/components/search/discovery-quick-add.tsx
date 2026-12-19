"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { DiscoveryItem } from "@/lib/discovery";
import {
  addGuestLine,
  createMutationId,
  detectCustomerSession,
  loadServerCart,
  readGuestCart,
  saveServerCart,
  type ServerCart,
} from "@/lib/live-cart";
import {
  fetchDiscoveryProduct,
  isDiscoveryProductEligible,
  performQuickAdd,
  type QuickAddResult,
} from "@/lib/quick-add";
import styles from "./discovery-quick-add.module.css";

export type DiscoveryQuickAddProps = {
  item: DiscoveryItem;
  locale: "ar" | "en";
  root: string;
  cartEnabled: boolean;
  sessionMode?: "loading" | "guest" | "customer";
  serverCart?: ServerCart | null;
  onServerCartChange?: (cart: ServerCart) => void;
  onConfigureNavigate?: (href: string) => void;
};

export function DiscoveryQuickAdd({
  item,
  locale,
  root,
  cartEnabled,
  sessionMode,
  serverCart,
  onServerCartChange,
  onConfigureNavigate,
}: DiscoveryQuickAddProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<QuickAddResult | null>(null);
  const en = locale === "en";

  if (!cartEnabled || !isDiscoveryProductEligible(item)) return null;

  async function handleQuickAdd() {
    if (busy || sessionMode === "loading") return;
    setBusy(true);
    setResult(null);
    try {
      let mode: "guest" | "customer";
      let activeCart: ServerCart | null = serverCart ?? null;
      if (sessionMode === "customer") {
        mode = "customer";
        if (!activeCart) {
          activeCart = await loadServerCart();
          onServerCartChange?.(activeCart);
        }
      } else if (sessionMode === "guest") {
        mode = "guest";
      } else {
        const customer = await detectCustomerSession();
        if (customer) {
          mode = "customer";
          activeCart = await loadServerCart();
          onServerCartChange?.(activeCart);
        } else {
          mode = "guest";
        }
      }

      const outcome = await performQuickAdd({
        item,
        root,
        cartEnabled,
        mode,
        serverCart: activeCart,
        fetchProduct: fetchDiscoveryProduct,
        readGuestCart,
        addGuestLine,
        saveServerCart,
        createMutationId,
      });
      if (outcome.status === "configure") {
        if (onConfigureNavigate) onConfigureNavigate(outcome.href);
        else router.push(outcome.href);
        return;
      }
      if (outcome.status === "added" && outcome.cart) {
        onServerCartChange?.(outcome.cart);
      }
      setResult(outcome);
    } catch {
      setResult({ status: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.root} dir={en ? "ltr" : "rtl"}>
      <button
        type="button"
        className={styles.button}
        disabled={busy || sessionMode === "loading"}
        onClick={() => void handleQuickAdd()}
        aria-label={en
          ? `Quick add ${item.name.en}`
          : `إضافة سريعة ${item.name.ar}`}
      >
        {busy
          ? (en ? "Adding…" : "جارٍ الإضافة…")
          : (en ? "Quick add" : "إضافة سريعة")}
      </button>
      {result?.status === "added" && (
        <p className={styles.feedback} role="status">
          {en
            ? `Added · Qty ${result.quantity} · `
            : `تمت الإضافة · الكمية ${result.quantity} · `}
          <bdi dir="ltr">{result.amount} {result.currency}</bdi>
        </p>
      )}
      {result?.status === "conflict" && (
        <p className={styles.feedback} role="alert">
          {en
            ? `Your cart has items from ${result.currentRestaurant || "another restaurant"}. It was not changed. `
            : `تحتوي سلتك على أطباق من ${result.currentRestaurant || "مطعم آخر"}. لم يتم تغييرها. `}
          <Link href={`${root}/cart`}>{en ? "View cart" : "عرض السلة"}</Link>
        </p>
      )}
      {result?.status === "unavailable" && (
        <p className={styles.feedback} role="alert">
          {en ? "This dish is no longer available." : "هذا الطبق لم يعد متاحًا."}
        </p>
      )}
      {result?.status === "stale" && (
        <p className={styles.feedback} role="alert">
          {en
            ? "Your cart changed elsewhere. Refresh and try again."
            : "تغيرت سلتك من جهاز آخر. حدّث وحاول مرة أخرى."}
        </p>
      )}
      {result?.status === "limit" && (
        <p className={styles.feedback} role="alert">
          {en ? "Maximum quantity (99) reached." : "بلغت الحد الأقصى للكمية (99)."}
        </p>
      )}
      {result?.status === "error" && (
        <p className={styles.feedback} role="alert">
          {en ? "Could not add right now. Try again." : "تعذرت الإضافة الآن. حاول مرة أخرى."}
        </p>
      )}
    </div>
  );
}

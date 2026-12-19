"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, appRoot, RequestError } from "@/components/identity/api";
import { publishServerCart, type CartLine, type ServerCart } from "@/lib/live-cart";

type LocalizedName = { en?: string; ar?: string };

export type ReorderSkippedReason =
  | "item_unavailable"
  | "sold_out"
  | "option_unavailable"
  | "restaurant_unavailable"
  | "currency_mismatch";

export type ReorderSkippedItem = {
  item_id: string;
  name: LocalizedName;
  reason: ReorderSkippedReason | string;
};

export type ReorderRepricedItem = {
  item_id: string;
  name: LocalizedName;
  previous_amount: string;
  current_amount: string;
  currency: string;
};

export type ReorderResponse = {
  cart: ServerCart;
  added: CartLine[];
  skipped: ReorderSkippedItem[];
  repriced: ReorderRepricedItem[];
};

export type OrderReorderButtonProps = {
  orderId: string;
  locale: "ar" | "en";
  theme?: "light" | "dark";
  compact?: boolean;
};

type PanelState =
  | { kind: "idle" }
  | { kind: "confirm_replace" }
  | { kind: "summary"; result: ReorderResponse }
  | { kind: "error"; code: string; skipped: ReorderSkippedItem[] };

const skipReasonLabels: Record<string, { en: string; ar: string }> = {
  item_unavailable: { en: "No longer available", ar: "لم يعد متاحًا" },
  sold_out: { en: "Sold out", ar: "نفدت الكمية" },
  option_unavailable: { en: "Selected option unavailable", ar: "الخيار المحدد غير متاح" },
  restaurant_unavailable: { en: "Restaurant unavailable", ar: "المطعم غير متاح" },
  currency_mismatch: { en: "Currency changed", ar: "تغيرت العملة" },
};

function localizedText(name: LocalizedName | undefined, locale: "ar" | "en", fallback: string) {
  return name?.[locale] || name?.en || name?.ar || fallback;
}

function skipReasonText(reason: string, locale: "ar" | "en") {
  return skipReasonLabels[reason]?.[locale] ?? (locale === "en" ? "Unavailable" : "غير متاح");
}

function parseSkipped(data?: Record<string, unknown>): ReorderSkippedItem[] {
  if (!data || !Array.isArray(data.skipped)) return [];
  return data.skipped as ReorderSkippedItem[];
}

export function OrderReorderButton({
  orderId,
  locale,
  theme = "light",
  compact = false,
}: OrderReorderButtonProps) {
  const en = locale === "en";
  const router = useRouter();
  const cartHref = `${appRoot(locale, theme)}/cart`;

  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<PanelState>({ kind: "idle" });

  async function submitReorder(replaceCart: boolean) {
    setBusy(true);
    try {
      const result = await api<ReorderResponse>(
        `account/orders/${encodeURIComponent(orderId)}/reorder`,
        { replace_cart: replaceCart },
      );
      publishServerCart(result.cart);
      if (result.skipped.length === 0 && result.repriced.length === 0) {
        setPanel({ kind: "idle" });
        router.push(cartHref);
        return;
      }
      setPanel({ kind: "summary", result });
    } catch (err) {
      if (err instanceof RequestError) {
        if (err.status === 409 && err.message === "cart_restaurant_conflict") {
          setPanel({ kind: "confirm_replace" });
          return;
        }
        setPanel({
          kind: "error",
          code: err.status === 401 || err.status === 403 ? "unauthorized" : err.message,
          skipped: parseSkipped(err.data),
        });
        return;
      }
      setPanel({ kind: "error", code: "failed", skipped: [] });
    } finally {
      setBusy(false);
    }
  }

  const buttonStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: compact ? 36 : 44,
    paddingInline: compact ? 14 : 20,
    border: 0,
    borderRadius: 12,
    background: "var(--bb-text-brand)",
    color: "#fff",
    fontSize: compact ? 13 : 14,
    fontWeight: 800,
    cursor: busy ? "not-allowed" : "pointer",
    opacity: busy ? 0.65 : 1,
  };

  const secondaryButtonStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 38,
    paddingInline: 14,
    border: "1px solid var(--bb-border-default)",
    borderRadius: 12,
    background: "var(--bb-background-default)",
    color: "var(--bb-text-primary)",
    fontSize: 13,
    fontWeight: 700,
    cursor: busy ? "not-allowed" : "pointer",
    textDecoration: "none",
  };

  const panelStyle: React.CSSProperties = {
    display: "grid",
    gap: 10,
    padding: 14,
    border: "1px solid var(--bb-border-default)",
    borderRadius: 16,
    background: "var(--bb-background-secondary)",
    color: "var(--bb-text-primary)",
    fontSize: 13,
    lineHeight: 1.45,
  };

  const errorMessage = (code: string) => {
    switch (code) {
      case "restaurant_unavailable":
        return en
          ? "This restaurant is currently unavailable. Nothing was added and your cart was not changed."
          : "هذا المطعم غير متاح حاليًا. لم يُضَف أي صنف ولم تتغير سلتك.";
      case "no_available_items":
        return en
          ? "None of the items from this order are currently available. Your cart was not changed."
          : "لا تتوفر أي أصناف من هذا الطلب حاليًا. لم تتغير سلتك.";
      case "cart_unavailable":
        return en
          ? "Your current cart items could not be updated with this order. Your cart was not changed."
          : "تعذّر دمج هذا الطلب مع الأصناف الحالية في سلتك. لم تتغير سلتك.";
      case "unauthorized":
        return en
          ? "Please sign in with your customer account to reorder."
          : "يرجى تسجيل الدخول بحساب العميل لإعادة الطلب.";
      case "conflict":
        return en
          ? "Your cart was updated on another device. Please try again."
          : "تم تحديث سلتك من جهاز آخر. يرجى المحاولة مرة أخرى.";
      default:
        return en
          ? "Could not reorder right now. Please try again."
          : "تعذّرت إعادة الطلب حاليًا. يرجى المحاولة مرة أخرى.";
    }
  };

  return (
    <div style={{ display: "grid", gap: 10 }} dir={en ? "ltr" : "rtl"} lang={locale}>
      <div>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy}
          onClick={() => submitReorder(false)}
        >
          {busy
            ? en
              ? "Checking menu…"
              : "جارٍ التحقق من القائمة…"
            : en
              ? "Reorder"
              : "إعادة الطلب"}
        </button>
      </div>

      {panel.kind === "confirm_replace" && (
        <div role="alertdialog" aria-live="polite" style={panelStyle}>
          <strong>
            {en
              ? "Your cart has items from another restaurant. Replace cart and reorder?"
              : "سلتك تحتوي على أصناف من مطعم آخر. هل تريد استبدال السلة وإعادة الطلب؟"}
          </strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              style={buttonStyle}
              disabled={busy}
              onClick={() => submitReorder(true)}
            >
              {en ? "Confirm Replace" : "تأكيد الاستبدال"}
            </button>
            <button
              type="button"
              style={secondaryButtonStyle}
              disabled={busy}
              onClick={() => setPanel({ kind: "idle" })}
            >
              {en ? "Cancel" : "إلغاء"}
            </button>
          </div>
        </div>
      )}

      {panel.kind === "summary" && (
        <div role="status" aria-live="polite" style={panelStyle}>
          <strong>
            {en
              ? `Added ${panel.result.added.length} item(s) at today's prices.`
              : `تمت إضافة ${panel.result.added.length} صنفًا بالأسعار الحالية.`}
          </strong>

          {panel.result.repriced.length > 0 && (
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ fontWeight: 700 }}>
                {en ? "Price updates:" : "تحديثات الأسعار:"}
              </span>
              <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                {panel.result.repriced.map((item, idx) => (
                  <li key={`${item.item_id}-reprice-${idx}`}>
                    {localizedText(item.name, locale, item.item_id)}:{" "}
                    <bdi dir="ltr">
                      {item.previous_amount} → {item.current_amount} {item.currency}
                    </bdi>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {panel.result.skipped.length > 0 && (
            <div style={{ display: "grid", gap: 4 }}>
              <span style={{ fontWeight: 700 }}>
                {en ? "Skipped items:" : "أصناف لم تُضَف:"}
              </span>
              <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                {panel.result.skipped.map((item, idx) => (
                  <li key={`${item.item_id}-skip-${idx}`}>
                    {localizedText(item.name, locale, item.item_id)} —{" "}
                    {skipReasonText(item.reason, locale)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <Link href={cartHref} style={{ ...buttonStyle, textDecoration: "none" }}>
              {en ? "Go to cart" : "الانتقال إلى السلة"}
            </Link>
          </div>
        </div>
      )}

      {panel.kind === "error" && (
        <div role="alert" style={panelStyle}>
          <span>{errorMessage(panel.code)}</span>
          {panel.skipped.length > 0 && (
            <ul style={{ margin: 0, paddingInlineStart: 18 }}>
              {panel.skipped.map((item, idx) => (
                <li key={`${item.item_id}-err-${idx}`}>
                  {localizedText(item.name, locale, item.item_id)} —{" "}
                  {skipReasonText(item.reason, locale)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

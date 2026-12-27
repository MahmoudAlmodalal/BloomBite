"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { parsePreview } from "@/lib/qa-preview";
import { Suspense, useCallback, useEffect, useState } from "react";
import { appRoot, RequestError } from "@/components/identity/api";
import { CartAwareHomeNav } from "@/components/home/cart-aware-home-nav";
import {
  deliveryStatusLabel,
  fetchOrders,
  orderStatusLabel,
  paymentStatusLabel,
  type LiveOrder,
  type OrderScope,
} from "@/lib/live-orders";
import { DarkOrdersScreen } from "./dark-orders-screen";
import { OrdersScreen } from "./orders-screen";
import styles from "./live-orders.module.css";
import { OrderReorderButton } from "./order-reorder-button";
import { ReturnProgress } from "./payment-controls";

type Props = {
  locale?: "ar" | "en";
  theme?: "light" | "dark";
};

const SCOPES: OrderScope[] = ["all", "current", "past"];

function formatTimestamp(iso: string, locale: "ar" | "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale === "ar" ? "ar-EG" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function LiveOrdersContent({ locale = "ar", theme = "light" }: Props) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  const homeHref = root || "/";
  const ordersHref = `${root}/orders`;
  const signInHref = `${root}/sign-in?next=${encodeURIComponent(ordersHref)}`;

  const [scope, setScope] = useState<OrderScope>("all");
  const [orders, setOrders] = useState<LiveOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<"unauthorized" | "failed" | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async (activeScope: OrderScope) => {
    setLoading(true);
    setErrorCode(null);
    try {
      const rows = await fetchOrders(activeScope);
      setOrders(rows);
      setErrorCode(null);
    } catch (err) {
      setOrders([]);
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        setErrorCode("unauthorized");
      } else {
        setErrorCode("failed");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchOrders(scope)
      .then(rows => {
        if (!active) return;
        setOrders(rows);
        setErrorCode(null);
      })
      .catch(err => {
        if (!active) return;
        setOrders([]);
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          setErrorCode("unauthorized");
        } else {
          setErrorCode("failed");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scope, reloadTick]);

  const handleScope = (nextScope: OrderScope) => {
    if (nextScope === scope) return;
    setLoading(true);
    setErrorCode(null);
    setScope(nextScope);
  };

  const handleRefresh = () => {
    setLoading(true);
    setErrorCode(null);
    setReloadTick(tick => tick + 1);
  };

  const scopeLabel = (value: OrderScope) => {
    if (value === "current") return en ? "Current" : "الحالية";
    if (value === "past") return en ? "Past" : "السابقة";
    return en ? "All" : "الكل";
  };

  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link className={styles.iconButton} href={homeHref}>
            {en ? "Home" : "الرئيسية"}
          </Link>
          <h1 className={styles.headerTitle}>{en ? "Orders" : "الطلبات"}</h1>
          <button
            className={styles.iconButton}
            type="button"
            onClick={handleRefresh}
            disabled={loading}
          >
            {en ? "Refresh" : "تحديث"}
          </button>
        </header>

        <div className={styles.filters} role="group" aria-label={en ? "Order filters" : "تصفية الطلبات"}>
          {SCOPES.map(value => (
            <button
              key={value}
              type="button"
              className={styles.filterChip}
              aria-pressed={scope === value}
              onClick={() => handleScope(value)}
            >
              {scopeLabel(value)}
            </button>
          ))}
        </div>

        <main aria-live="polite">
          {loading && orders.length === 0 && (
            <div className={styles.stateBox}>
              <p>{en ? "Loading your orders…" : "جارٍ تحميل طلباتك…"}</p>
            </div>
          )}

          {!loading && errorCode === "unauthorized" && (
            <div className={styles.stateBox}>
              <h2>{en ? "Sign in required" : "يلزم تسجيل الدخول"}</h2>
              <p>
                {en
                  ? "Sign in with your customer account to view your live order history."
                  : "سجّل الدخول بحساب العميل لعرض سجل طلباتك المباشر."}
              </p>
              <Link className={styles.primaryAction} href={signInHref}>
                {en ? "Sign in" : "تسجيل الدخول"}
              </Link>
            </div>
          )}

          {!loading && errorCode === "failed" && (
            <div className={styles.stateBox} role="alert">
              <h2>{en ? "Could not load orders" : "تعذّر تحميل الطلبات"}</h2>
              <p>
                {en
                  ? "Check your connection and try refreshing your order history."
                  : "تحقّق من الاتصال وأعد المحاولة لتحديث سجل طلباتك."}
              </p>
              <button className={styles.primaryAction} type="button" onClick={() => void load(scope)}>
                {en ? "Retry" : "إعادة المحاولة"}
              </button>
            </div>
          )}

          {!loading && !errorCode && orders.length === 0 && (
            <div className={styles.stateBox}>
              <h2>{en ? "No orders yet" : "لا توجد طلبات بعد"}</h2>
              <p>
                {scope === "current"
                  ? en
                    ? "You have no active orders right now."
                    : "لا توجد طلبات نشطة حاليًا."
                  : scope === "past"
                    ? en
                      ? "You have no past orders yet."
                      : "لا توجد طلبات سابقة بعد."
                    : en
                      ? "Your live orders will appear here after you place one."
                      : "ستظهر طلباتك المباشرة هنا بعد إرسال أول طلب."}
              </p>
            </div>
          )}

          {!errorCode && orders.length > 0 && (
            <div className={styles.list}>
              {orders.map(order => {
                const count = order.lines.reduce((sum, line) => sum + line.quantity, 0);
                const summary = order.lines
                  .map(line => line.name[locale] || line.name.en || line.name.ar)
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <article key={order.id} className={styles.card}>
                    <Link
                      href={`${ordersHref}/${encodeURIComponent(order.id)}`}
                      className={styles.cardLink}
                    >
                      <div className={styles.cardHeader}>
                        <div>
                          <div className={styles.reference} dir="ltr">
                            {order.reference}
                          </div>
                          <div className={styles.restaurant}>
                            {order.restaurant_name[locale] ||
                              order.restaurant_name.en ||
                              order.restaurant_slug}
                          </div>
                          <div className={styles.meta}>
                            {formatTimestamp(order.created_at, locale)}
                          </div>
                        </div>
                        <div className={styles.total} dir="ltr">
                          {order.total} {order.currency}
                        </div>
                      </div>

                      {summary && (
                        <p className={styles.meta}>
                          {count} {en ? (count === 1 ? "item" : "items") : "صنف"} · {summary}
                        </p>
                      )}

                      <div className={styles.badges}>
                        <span className={styles.badge}>
                          {orderStatusLabel(order.order_status, locale)}
                        </span>
                        <span className={styles.badge}>
                          {deliveryStatusLabel(order.delivery_status, locale)}
                        </span>
                        <span
                          className={`${styles.badge} ${
                            order.payment_status === "cash_due" ? styles.badgeHighlight : ""
                          }`}
                        >
                          {paymentStatusLabel(order.payment_status, locale)}
                        </span>
                      </div>
                      <ReturnProgress order={order} locale={locale} />
                    </Link>
                    {order.order_status !== "awaiting_payment" &&
                      <OrderReorderButton orderId={order.id} locale={locale} theme={theme} compact />}
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>

      <div className={styles.navPosition}>
        <CartAwareHomeNav
          locale={locale}
          theme={theme}
          active="orders"
          homeHref={homeHref}
          cartHref={`${root}/cart`}
          accountHref={`${root}/account`}
        />
      </div>
    </div>
  );
}

function OrdersRouter(props: Props) {
  const params = useSearchParams();
  if (parsePreview(params.get("demo"))) {
    if (props.theme === "dark") {
      const root = appRoot(props.locale ?? "ar", "dark");
      return (
        <DarkOrdersScreen
          locale={props.locale ?? "ar"}
          accountHref={`${root}/account`}
          detailsReady
        />
      );
    }
    return <OrdersScreen />;
  }
  return <LiveOrdersContent {...props} />;
}

export function LiveOrdersScreen(props: Props) {
  return (
    <Suspense fallback={<LiveOrdersContent {...props} />}>
      <OrdersRouter {...props} />
    </Suspense>
  );
}

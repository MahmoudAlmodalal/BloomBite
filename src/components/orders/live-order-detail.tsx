"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { appRoot, RequestError } from "@/components/identity/api";
import {
  deliveryStatusLabel,
  fetchOrder,
  orderStatusLabel,
  paymentStatusLabel,
  type LiveOrder,
} from "@/lib/live-orders";
import styles from "./live-orders.module.css";
import { OrderCancelControls } from "./order-cancel-controls";
import { OrderReorderButton } from "./order-reorder-button";

type SlotRenderer = ReactNode | ((order: LiveOrder, refresh: () => void) => ReactNode);

type Props = {
  orderId: string;
  locale?: "ar" | "en";
  theme?: "light" | "dark";
  /** Mount slot for Wave 3 (#71) cancellation controls. */
  cancelSlot?: SlotRenderer;
  /** Mount slot for Wave 3 (#73) reorder controls. */
  reorderSlot?: SlotRenderer;
};

function lineIdentity(line: LiveOrder["lines"][number], index: number) {
  const picks = line.selections
    .map(sel => `${sel.group_id}:${sel.choice_id}`)
    .sort()
    .join("/");
  return `${line.restaurant_id}/${line.item_id}/${picks}/${index}`;
}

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

function renderSlot(slot: SlotRenderer | undefined, order: LiveOrder, refresh: () => void) {
  if (!slot) return null;
  return typeof slot === "function" ? slot(order, refresh) : slot;
}

export function LiveOrderDetail({
  orderId,
  locale = "ar",
  theme = "light",
  cancelSlot,
  reorderSlot,
}: Props) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  const ordersHref = `${root}/orders`;
  const signInHref = `${root}/sign-in?next=${encodeURIComponent(`${ordersHref}/${orderId}`)}`;

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<"not_found" | "unauthorized" | "failed" | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    fetchOrder(orderId)
      .then(data => {
        if (!active) return;
        setOrder(data);
        setErrorCode(null);
      })
      .catch(err => {
        if (!active) return;
        setOrder(null);
        if (err instanceof RequestError && err.status === 404) {
          setErrorCode("not_found");
        } else if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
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
  }, [orderId, reloadTick]);

  const handleRefresh = () => {
    setLoading(true);
    setErrorCode(null);
    setReloadTick(tick => tick + 1);
  };

  const timeline = order?.timeline ?? [];

  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link className={styles.iconButton} href={ordersHref}>
            {en ? "Orders" : "الطلبات"}
          </Link>
          <h1 className={styles.headerTitle}>{en ? "Order details" : "تفاصيل الطلب"}</h1>
          <button
            className={styles.iconButton}
            type="button"
            onClick={handleRefresh}
            disabled={loading}
          >
            {en ? "Refresh" : "تحديث"}
          </button>
        </header>

        <main className={styles.list} aria-live="polite">
          {loading && !order && (
            <div className={styles.stateBox}>
              <p>{en ? "Loading order details…" : "جارٍ تحميل تفاصيل الطلب…"}</p>
            </div>
          )}

          {!loading && errorCode === "unauthorized" && (
            <div className={styles.stateBox}>
              <h2>{en ? "Sign in required" : "يلزم تسجيل الدخول"}</h2>
              <p>
                {en
                  ? "Sign in with your customer account to view this order."
                  : "سجّل الدخول بحساب العميل لعرض هذا الطلب."}
              </p>
              <Link className={styles.primaryAction} href={signInHref}>
                {en ? "Sign in" : "تسجيل الدخول"}
              </Link>
            </div>
          )}

          {!loading && errorCode === "not_found" && (
            <div className={styles.stateBox} role="alert">
              <h2>{en ? "Order not found" : "الطلب غير موجود"}</h2>
              <p>
                {en
                  ? "We could not find this order in your account."
                  : "تعذّر العثور على هذا الطلب في حسابك."}
              </p>
              <Link className={styles.primaryAction} href={ordersHref}>
                {en ? "Back to orders" : "العودة إلى الطلبات"}
              </Link>
            </div>
          )}

          {!loading && errorCode === "failed" && (
            <div className={styles.stateBox} role="alert">
              <h2>{en ? "Could not load order" : "تعذّر تحميل الطلب"}</h2>
              <p>
                {en
                  ? "Check your connection and try refreshing this receipt."
                  : "تحقّق من الاتصال وأعد المحاولة لتحديث هذا الإيصال."}
              </p>
              <button className={styles.primaryAction} type="button" onClick={handleRefresh}>
                {en ? "Retry" : "إعادة المحاولة"}
              </button>
            </div>
          )}

          {order && (
            <>
              <section className={styles.card}>
                <div className={styles.reference} dir="ltr">
                  {order.reference}
                </div>
                <div className={styles.restaurant}>
                  {order.restaurant_name[locale] ||
                    order.restaurant_name.en ||
                    order.restaurant_slug}
                </div>
                <p className={styles.meta}>
                  {order.fulfillment_mode === "platform"
                    ? en
                      ? "Platform delivery"
                      : "التوصيل عبر المنصة"
                    : en
                      ? "Merchant delivery"
                      : "التوصيل عبر المطعم"}
                </p>
                {order.prep_time_minutes !== null && (
                  <p className={styles.prepEstimate}>
                    {en
                      ? `Estimated prep time: ${order.prep_time_minutes} min`
                      : `وقت التحضير المتوقع: ${order.prep_time_minutes} دقيقة`}
                  </p>
                )}
              </section>

              <section className={styles.card} aria-labelledby="detail-status-title">
                <h2 id="detail-status-title" className={styles.sectionTitle}>
                  {en ? "Status" : "الحالة"}
                </h2>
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
                {order.approved_cash && (
                  <p className={styles.meta}>
                    {en ? "Approved cash amount" : "المبلغ النقدي المعتمد"}{" "}
                    <strong dir="ltr">{order.approved_cash} {order.currency}</strong>
                  </p>
                )}
              </section>

              {order.delivery_code && (
                <section className={styles.card}>
                  <h2 className={styles.sectionTitle}>{en ? "Delivery code" : "رمز التسليم"}</h2>
                  <strong className={styles.reference} dir="ltr">{order.delivery_code}</strong>
                  <p className={styles.meta}>
                    {en
                      ? "Share this code with the driver only when you receive your order."
                      : "شارك الرمز مع السائق فقط عند استلام طلبك."}
                  </p>
                </section>
              )}

              {cancelSlot !== undefined ? (
                renderSlot(cancelSlot, order, handleRefresh)
              ) : (
                <OrderCancelControls
                  order={order}
                  locale={locale}
                  onUpdated={updated => setOrder(updated)}
                  onConflict={handleRefresh}
                />
              )}
              {reorderSlot !== undefined ? (
                renderSlot(reorderSlot, order, handleRefresh)
              ) : (
                <OrderReorderButton orderId={order.id} locale={locale} theme={theme} />
              )}

              <section className={styles.card} aria-labelledby="detail-items-title">
                <h2 id="detail-items-title" className={styles.sectionTitle}>
                  {en ? "Receipt items" : "تفاصيل الطلب"}
                </h2>
                <div className={styles.rows}>
                  {order.lines.map((line, index) => (
                    <div key={lineIdentity(line, index)} className={styles.lineItem}>
                      <div className={styles.lineHeader}>
                        <span>
                          {line.quantity} × {line.name[locale] || line.name.en || line.name.ar}
                        </span>
                        <bdi dir="ltr">
                          {line.amount} {line.currency}
                        </bdi>
                      </div>
                      {line.choice_names.length > 0 && (
                        <p className={styles.meta}>
                          {line.choice_names
                            .map(choice => choice[locale] || choice.en || choice.ar)
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
                <div className={styles.rows}>
                  <div className={styles.row}>
                    <span className={styles.rowLabel}>{en ? "Subtotal" : "المجموع الفرعي"}</span>
                    <span className={styles.rowValue}>
                      <bdi dir="ltr">
                        {order.subtotal} {order.currency}
                      </bdi>
                    </span>
                  </div>
                  <div className={styles.row}>
                    <span className={styles.rowLabel}>{en ? "Delivery fee" : "رسوم التوصيل"}</span>
                    <span className={styles.rowValue}>
                      <bdi dir="ltr">
                        {order.fee} {order.currency}
                      </bdi>
                    </span>
                  </div>
                  <div className={styles.row}>
                    <span className={styles.rowLabel}>{en ? "Discount" : "الخصم"}</span>
                    <span className={styles.rowValue}>
                      <bdi dir="ltr">
                        {order.discount} {order.currency}
                      </bdi>
                    </span>
                  </div>
                  <div className={styles.row}>
                    <strong>{en ? "Total" : "الإجمالي"}</strong>
                    <strong>
                      <bdi dir="ltr">
                        {order.total} {order.currency}
                      </bdi>
                    </strong>
                  </div>
                </div>
              </section>

              <section className={styles.card} aria-labelledby="detail-destination-title">
                <h2 id="detail-destination-title" className={styles.sectionTitle}>
                  {en ? "Delivery details" : "تفاصيل التوصيل"}
                </h2>
                <div className={styles.rows}>
                  {order.destination.name && (
                    <div className={styles.row}>
                      <span className={styles.rowLabel}>{en ? "Label" : "الاسم"}</span>
                      <span className={styles.rowValue}>{order.destination.name}</span>
                    </div>
                  )}
                  <div className={styles.row}>
                    <span className={styles.rowLabel}>{en ? "Address" : "العنوان"}</span>
                    <span className={styles.rowValue}>{order.destination.address}</span>
                  </div>
                  {order.destination.instructions && (
                    <div className={styles.row}>
                      <span className={styles.rowLabel}>{en ? "Instructions" : "التعليمات"}</span>
                      <span className={styles.rowValue}>{order.destination.instructions}</span>
                    </div>
                  )}
                  {order.notes && (
                    <div className={styles.row}>
                      <span className={styles.rowLabel}>{en ? "Order notes" : "ملاحظات الطلب"}</span>
                      <span className={styles.rowValue}>{order.notes}</span>
                    </div>
                  )}
                </div>
              </section>

              {timeline.length > 0 && (
                <section className={styles.card} aria-labelledby="detail-timeline-title">
                  <h2 id="detail-timeline-title" className={styles.sectionTitle}>
                    {en ? "Timeline" : "سجل الحالة"}
                  </h2>
                  <ol className={styles.timeline}>
                    {timeline.map(event => (
                      <li key={event.id} className={styles.timelineItem}>
                        <strong>
                          {orderStatusLabel(
                            event.to_status as LiveOrder["order_status"],
                            locale,
                          )}
                        </strong>
                        {event.reason && <p className={styles.meta}>{event.reason}</p>}
                        <span className={styles.timelineMeta}>
                          {formatTimestamp(event.created_at, locale)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

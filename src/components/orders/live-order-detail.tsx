"use client";

import Link from "next/link";
import { PaymentControls } from "./payment-controls";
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
import { OrderReviewSection } from "./order-review-section";

type SlotRenderer = ReactNode | ((order: LiveOrder, refresh: () => void) => ReactNode);

type Props = {
  orderId: string;
  locale?: "ar" | "en";
  theme?: "light" | "dark";
  /** Mount slot for Wave 3 (#71) cancellation controls. */
  cancelSlot?: SlotRenderer;
  /** Mount slot for Wave 3 (#73) reorder controls. */
  reorderSlot?: SlotRenderer;
  /** Mount slot for #106 customer review controls. */
  reviewSlot?: SlotRenderer;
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

function DriverLocation({
  position,
  locale,
}: {
  position: NonNullable<LiveOrder["driver_location"]>;
  locale: "ar" | "en";
}) {
  const { latitude, longitude, recorded_at } = position;
  const recorded = Date.parse(recorded_at);
  const [fresh, setFresh] = useState(() => {
    const age = Date.now() - recorded;
    return age >= 0 && age < 60_000;
  });
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(false), recorded + 60_000 - Date.now());
    return () => window.clearTimeout(timer);
  }, [recorded, fresh]);

  if (!fresh || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const en = locale === "en";
  return (
    <section className={styles.card}>
      <h2 className={styles.sectionTitle}>{en ? "Driver location" : "موقع السائق"}</h2>
      <bdi dir="ltr">{latitude}, {longitude}</bdi>
      <p className={styles.meta}>
        {en ? "Updated" : "آخر تحديث"}{" "}
        <time dateTime={recorded_at}>
          {new Date(recorded).toLocaleTimeString(en ? "en-US" : "ar-EG")}
        </time>
      </p>
    </section>
  );
}

export function LiveOrderDetail({
  orderId,
  locale = "ar",
  theme = "light",
  cancelSlot,
  reorderSlot,
  reviewSlot,
}: Props) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  const ordersHref = `${root}/orders`;
  const signInHref = `${root}/sign-in?next=${encodeURIComponent(`${ordersHref}/${orderId}`)}`;

  const [receipt, setOrder] = useState<LiveOrder | null>(null);
  const order = receipt?.id === orderId ? receipt : null;
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<"not_found" | "unauthorized" | "failed" | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let generation = 0;
    let timer: number | undefined;
    function interrupt() {
      generation++;
      window.clearTimeout(timer);
      setLoading(false);
      setErrorCode("failed");
    }

    async function refresh() {
      window.clearTimeout(timer);
      const request = ++generation;
      try {
        const data = await fetchOrder(orderId);
        if (generation !== request) return;
        setOrder(data);
        setErrorCode(null);
        if (["failed", "delivered", "cancelled", "expired", "rejected"].includes(data.order_status)) {
          return;
        }
      } catch (err) {
        if (generation !== request) return;
        if (err instanceof RequestError && [401, 403, 404].includes(err.status)) {
          setOrder(null);
          setErrorCode(err.status === 404 ? "not_found" : "unauthorized");
          return;
        }
        setErrorCode("failed");
      } finally {
        if (generation === request) setLoading(false);
      }
      timer = window.setTimeout(refresh, 15_000);
    }

    function visibilityChanged() {
      if (document.hidden) interrupt();
      else void refresh();
    }

    void refresh();
    window.addEventListener("offline", interrupt);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.removeEventListener("offline", interrupt);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [orderId, reloadTick]);

  const handleRefresh = () => {
    setLoading(true);
    setReloadTick(tick => tick + 1);
  };

  const timeline = [...new Map(order?.timeline?.map(event => [event.id, event])).values()]
    .filter(event => event.from_status !== event.to_status || event.event_type === "cancellation_requested");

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

        <main className={styles.list}>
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

          {!order && !loading && errorCode === "failed" && (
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

              <section className={styles.card} aria-labelledby="detail-status-title" aria-live="polite" aria-atomic="true">
                <h2 id="detail-status-title" className={styles.sectionTitle}>
                  {en ? "Status" : "الحالة"}
                </h2>
                {errorCode === "failed" && (
                  <p className={styles.meta}>
                    {en ? "Showing last confirmed status" : "نعرض آخر حالة مؤكدة"}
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
                {order.approved_cash && (
                  <p className={styles.meta}>
                    {en ? "Approved cash amount" : "المبلغ النقدي المعتمد"}{" "}
                    <strong dir="ltr">{order.approved_cash} {order.currency}</strong>
                  </p>
                )}
              </section>

              <PaymentControls order={order} locale={locale} theme={theme} onUpdated={setOrder} />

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

              {!errorCode && order.order_status === "out_for_delivery" &&
                order.delivery_status === "picked_up" && order.driver_location && (
                  <DriverLocation
                    key={order.driver_location.recorded_at}
                    position={order.driver_location}
                    locale={locale}
                  />
                )}

              {timeline.length > 0 && (
                <section className={styles.card} aria-labelledby="detail-timeline-title">
                  <h2 id="detail-timeline-title" className={styles.sectionTitle}>
                    {en ? "Timeline" : "سجل الحالة"}
                  </h2>
                  <ol className={styles.timeline}>
                    {timeline.map(event => (
                      <li key={event.id} className={styles.timelineItem}>
                        <strong>
                          {event.event_type === "picked_up"
                            ? deliveryStatusLabel("picked_up", locale)
                            : event.event_type === "cancellation_requested"
                              ? en ? "Cancellation requested" : "طُلب الإلغاء"
                              : orderStatusLabel(event.to_status as LiveOrder["order_status"], locale)}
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

              {cancelSlot !== undefined ? (
                renderSlot(cancelSlot, order, handleRefresh)
              ) : (
                <OrderCancelControls
                  order={order}
                  locale={locale}
                  onUpdated={updated => {
                    setOrder(updated);
                    handleRefresh();
                  }}
                  onConflict={handleRefresh}
                />
              )}
              {order.order_status === "awaiting_payment" ? null : reorderSlot !== undefined ? (
                renderSlot(reorderSlot, order, handleRefresh)
              ) : (
                <OrderReorderButton orderId={order.id} locale={locale} theme={theme} />
              )}
              {reviewSlot !== undefined ? (
                renderSlot(reviewSlot, order, handleRefresh)
              ) : order.order_status === "delivered" && order.delivery_status === "delivered" ? (
                <OrderReviewSection key={order.id} order={order} locale={locale} />
              ) : null}

              <Link className={styles.primaryAction} href={`${root}/help?order=${order.id}`}>
                {en ? "Get help with this order" : "طلب مساعدة بشأن هذا الطلب"}
              </Link>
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
                  {order.promotion_code && (
                    <div className={styles.row}>
                      <span className={styles.rowLabel}>{en ? "Promotion" : "العرض الترويجي"}</span>
                      <span className={styles.rowValue}>
                        <bdi dir="ltr">{order.promotion_code}</bdi>
                      </span>
                    </div>
                  )}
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
            </>
          )}
        </main>
      </div>
    </div>
  );
}

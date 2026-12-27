"use client";

import Link from "next/link";
import { PaymentControls } from "@/components/orders/payment-controls";
import { useEffect, useState } from "react";
import { appRoot, RequestError } from "@/components/identity/api";
import {
  cacheOrderReceipt,
  deliveryStatusLabel,
  fetchOrder,
  orderStatusLabel,
  paymentStatusLabel,
  readCachedOrderReceipt,
  type LiveOrder,
} from "@/lib/live-orders";
import { ConfirmationGlyph } from "./confirmation-glyph";
import cart from "./cart.module.css";
import styles from "./confirmation.module.css";

type Props = {
  orderId: string;
  locale?: "ar" | "en";
  theme?: "light" | "dark";
};

function lineIdentity(line: LiveOrder["lines"][number]) {
  const picks = line.selections
    .map(sel => `${sel.group_id}:${sel.choice_id}`)
    .sort()
    .join("/");
  return `${line.restaurant_id}/${line.item_id}/${picks}`;
}

export function LiveConfirmation({ orderId, locale = "ar", theme = "light" }: Props) {
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const root = appRoot(locale, theme);
  const homeHref = root || "/";
  const ordersHref = `${root}/orders`;

  const [order, setOrder] = useState<LiveOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const cached = readCachedOrderReceipt(orderId);
    async function load() {
      try {
        const fetched = await fetchOrder(orderId);
        if (!active) return;
        cacheOrderReceipt(fetched);
        setOrder(fetched);
        setFailed(false);
      } catch (err) {
        if (!active) return;
        if (err instanceof RequestError && [401, 403, 404].includes(err.status)) {
          setOrder(null);
          setFailed(true);
        } else if (cached) {
          setOrder(cached);
          setFailed(false);
        } else {
          setFailed(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [orderId]);

  const complete = order && order.order_status !== "awaiting_payment";
  const title = loading
    ? en ? "Loading receipt…" : "جارٍ تحميل الإيصال…"
    : order
      ? order.order_status === "awaiting_payment"
        ? en ? "Order saved — awaiting payment" : "تم حفظ الطلب — بانتظار الدفع"
        : en ? "Order placed" : "تم إرسال الطلب"
      : en ? "Order receipt not found" : "تعذّر العثور على إيصال الطلب";

  return (
    <main className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.frame}>
        <Link className={styles.close} href={homeHref} aria-label={en ? "Close" : "إغلاق"}>
          <ConfirmationGlyph arDark={arDark} dark={dark} name="close" />
        </Link>

        <div className={styles.illustration} aria-hidden="true" data-complete={Boolean(complete)}>
          <span className={styles.ring}>
            <ConfirmationGlyph arDark={arDark} dark={dark} name={complete ? "success" : "note"} />
          </span>
        </div>

        <header className={styles.message}>
          {order && <span className={styles.badge} dir="ltr">{order.reference}</span>}
          <h1>{title}</h1>
          {order && (
            <p>
              {order.restaurant_name[locale] || order.restaurant_name.en || order.restaurant_slug}
            </p>
          )}
          {!loading && !order && failed && (
            <p role="alert">
              {en
                ? "We could not load this receipt. Check your orders history or return home."
                : "تعذّر تحميل هذا الإيصال. تحقّق من سجل طلباتك أو عُد إلى الرئيسية."}
            </p>
          )}
        </header>

        {order && (
          <>
            <section className={styles.summary} aria-labelledby="order-statuses-title">
              <h2 id="order-statuses-title">{en ? "Status" : "الحالة"}</h2>
              <dl>
                <div>
                  <dt>{en ? "Order status" : "حالة الطلب"}</dt>
                  <dd>{orderStatusLabel(order.order_status, locale)}</dd>
                </div>
                <div>
                  <dt>{en ? "Delivery status" : "حالة التوصيل"}</dt>
                  <dd>{deliveryStatusLabel(order.delivery_status, locale)}</dd>
                </div>
                <div>
                  <dt>{en ? "Payment" : "الدفع"}</dt>
                  <dd data-payment-status={order.payment_status}>
                    {paymentStatusLabel(order.payment_status, locale)}
                  </dd>
                </div>
                <div>
                  <dt>{en ? "Fulfillment" : "طريقة التوصيل"}</dt>
                  <dd>
                    {order.fulfillment_mode === "platform"
                      ? en ? "Platform delivery" : "التوصيل عبر المنصة"
                      : en ? "Merchant delivery" : "التوصيل عبر المطعم"}
                  </dd>
                </div>
              </dl>
            </section>

            <PaymentControls order={order} locale={locale} theme={theme} onUpdated={setOrder} />

            <section className={styles.summary} aria-labelledby="order-items-title">
              <h2 id="order-items-title">{en ? "Receipt" : "الإيصال"}</h2>
              <dl>
                {order.lines.map(line => (
                  <div key={lineIdentity(line)}>
                    <dt>
                      {line.quantity} × {line.name[locale]}
                      {line.choice_names.length > 0 && (
                        <> ({line.choice_names.map(name => name[locale]).join(" · ")})</>
                      )}
                    </dt>
                    <dd>
                      <bdi dir="ltr">
                        {line.amount} {line.currency}
                      </bdi>
                    </dd>
                  </div>
                ))}
                <div>
                  <dt>{en ? "Subtotal" : "المجموع الفرعي"}</dt>
                  <dd><bdi dir="ltr">{order.subtotal} {order.currency}</bdi></dd>
                </div>
                <div>
                  <dt>{en ? "Delivery fee" : "رسوم التوصيل"}</dt>
                  <dd><bdi dir="ltr">{order.fee} {order.currency}</bdi></dd>
                </div>
                {order.promotion_code && (
                  <div>
                    <dt>{en ? "Promotion" : "العرض الترويجي"}</dt>
                    <dd><bdi dir="ltr">{order.promotion_code}</bdi></dd>
                  </div>
                )}
                <div>
                  <dt>{en ? "Discount" : "الخصم"}</dt>
                  <dd><bdi dir="ltr">{order.discount} {order.currency}</bdi></dd>
                </div>
                <div>
                  <dt><strong>{en ? "Total" : "الإجمالي"}</strong></dt>
                  <dd><strong><bdi dir="ltr">{order.total} {order.currency}</bdi></strong></dd>
                </div>
              </dl>
            </section>

            <section className={styles.summary} aria-labelledby="order-destination-title">
              <h2 id="order-destination-title">{en ? "Delivery details" : "تفاصيل التوصيل"}</h2>
              <dl>
                {order.destination.name && (
                  <div>
                    <dt>{en ? "Label" : "الاسم"}</dt>
                    <dd>{order.destination.name}</dd>
                  </div>
                )}
                <div>
                  <dt>{en ? "Address" : "العنوان"}</dt>
                  <dd>{order.destination.address}</dd>
                </div>
                {order.destination.instructions && (
                  <div>
                    <dt>{en ? "Instructions" : "تعليمات التوصيل"}</dt>
                    <dd>{order.destination.instructions}</dd>
                  </div>
                )}
                {order.notes && (
                  <div>
                    <dt>{en ? "Order notes" : "ملاحظات الطلب"}</dt>
                    <dd>{order.notes}</dd>
                  </div>
                )}
              </dl>
            </section>
          </>
        )}

        <div className={styles.actions}>
          <Link className={cart.primary} href={ordersHref}>
            {en ? "View orders" : "عرض الطلبات"}
          </Link>
          <Link className={styles.secondary} href={homeHref}>
            {en ? "Back to home" : "العودة إلى الرئيسية"}
          </Link>
        </div>
      </div>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, replaceSession, RequestError, type Grant, type Session } from "./api";
import styles from "./kitchen-queue.module.css";

type LocalizedText = { ar: string; en: string };

type OrderLine = {
  item_id: string;
  quantity: number;
  name: LocalizedText;
  choice_names?: LocalizedText[];
  amount: string;
  currency: string;
};

type Destination = {
  name?: string;
  address?: string;
  instructions?: string;
};

type KitchenOrder = {
  id: string;
  reference: string;
  order_status: string;
  pickup_code?: string;
  delivery_status: string;
  payment_status: string;
  payment_method: string;
  fulfillment_mode: string;
  notes: string;
  lines: OrderLine[];
  destination: Destination;
  total: string;
  currency: string;
  prep_time_minutes: number | null;
  decline_reason: string;
  cancellation_requested_at: string | null;
  cancellation_request_reason: string;
  acceptance_deadline_at: string | null;
  created_at: string;
};

type Scope =
  | "active"
  | "awaiting_acceptance"
  | "accepted"
  | "preparing"
  | "ready"
  | "past"
  | "all";

const SCOPES: { id: Scope; label: [string, string] }[] = [
  { id: "active", label: ["Active", "النشطة"] },
  { id: "awaiting_acceptance", label: ["Awaiting acceptance", "بانتظار القبول"] },
  { id: "accepted", label: ["Accepted", "مقبولة"] },
  { id: "preparing", label: ["Preparing", "قيد التحضير"] },
  { id: "ready", label: ["Ready", "جاهزة"] },
  { id: "past", label: ["Past", "سابقة"] },
  { id: "all", label: ["All", "الكل"] },
];

const ORDER_STATUS_LABELS: Record<string, [string, string]> = {
  awaiting_acceptance: ["Awaiting acceptance", "بانتظار القبول"],
  accepted: ["Accepted", "مقبول"],
  preparing: ["Preparing", "قيد التحضير"],
  ready: ["Ready for pickup", "جاهز للاستلام"],
  delivery_review: ["Delivery under review", "التوصيل قيد المراجعة"],
  out_for_delivery: ["Out for delivery", "في طريق التوصيل"],
  failed: ["Delivery failed", "تعذر التوصيل"],
  delivered: ["Delivered", "تم التوصيل"],
  rejected: ["Declined", "مرفوض"],
  cancelled: ["Cancelled", "ملغى"],
  expired: ["Expired", "منتهي الصلاحية"],
};

const DELIVERY_STATUS_LABELS: Record<string, [string, string]> = {
  pending: ["Delivery pending", "توصيل قيد الانتظار"],
  assigned: ["Driver assigned", "تم تعيين سائق"],
  picked_up: ["Picked up", "تم الاستلام"],
  failed: ["Delivery failed", "تعذر التوصيل"],
  delivered: ["Delivered", "تم التوصيل"],
  cancelled: ["Delivery cancelled", "أُلغي التوصيل"],
};

const PAYMENT_STATUS_LABELS: Record<string, [string, string]> = {
  uncollected: ["Cash not collected", "لم يُحصّل المبلغ"],
  cash_due: ["Cash due", "الدفع عند الاستلام"],
  pending_payment: ["Pending payment", "بانتظار الدفع"],
  paid: ["Paid", "مدفوع"],
  refunded: ["Refunded", "مسترد"],
};

const ERROR_MESSAGES: Record<string, [string, string]> = {
  conflict: [
    "This order was updated by someone else. Queue refreshed.",
    "تم تحديث هذا الطلب من شخص آخر. تم تحديث القائمة.",
  ],
  invalid_transition: [
    "This order status has changed. Queue refreshed.",
    "تغيّرت حالة هذا الطلب. تم تحديث القائمة.",
  ],
  order_expired: [
    "Acceptance window has expired for this order. Queue refreshed.",
    "انتهت مهلة قبول هذا الطلب. تم تحديث القائمة.",
  ],
  order_not_found: [
    "This order is no longer available in your queue. Queue refreshed.",
    "لم يعد هذا الطلب متاحًا في قائمتك. تم تحديث القائمة.",
  ],
  invalid_prep_time: [
    "Enter a preparation time between 1 and 240 minutes.",
    "أدخل مدة تحضير بين ١ و ٢٤٠ دقيقة.",
  ],
  reason_required: [
    "Enter a decline reason before declining this order.",
    "أدخل سبب الرفض قبل رفض هذا الطلب.",
  ],
  invalid_stage: [
    "This preparation stage is not allowed.",
    "مرحلة التحضير هذه غير مسموح بها.",
  ],
};

function labelFor(map: Record<string, [string, string]>, key: string, en: boolean) {
  return map[key]?.[en ? 0 : 1] ?? key;
}

function formatTime(value: string | null, lang: "en" | "ar") {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "en" ? "en" : "ar", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function KitchenQueue({ user, grant }: { user: Session; grant: Grant }) {
  const en = user.language === "en";
  const lang = user.language;
  const [scope, setScope] = useState<Scope>("active");
  const [orders, setOrders] = useState<KitchenOrder[]>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<
    Record<string, { kind: "error" | "notice"; text: string }>
  >({});

  const fetchOrders = useCallback(
    async (targetScope: Scope) => {
      setLoading(true);
      setLoadError("");
      try {
        const result = await api<{ orders: KitchenOrder[] }>(
          `workspace/orders?grant_id=${grant.id}&scope=${targetScope}`,
          undefined,
          user.id,
        );
        setOrders(result.orders);
      } catch (err) {
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          replaceSession("/sign-in");
          return;
        }
        setLoadError(
          en ? "Could not load kitchen orders. Try again." : "تعذّر تحميل طلبات المطبخ. حاول مجددًا.",
        );
      } finally {
        setLoading(false);
      }
    },
    [en, grant.id, user.id],
  );

  useEffect(() => {
    let current = true;
    api<{ orders: KitchenOrder[] }>(
      `workspace/orders?grant_id=${grant.id}&scope=${scope}`,
      undefined,
      user.id,
    )
      .then(result => {
        if (!current) return;
        setOrders(result.orders);
        setLoadError("");
      })
      .catch(err => {
        if (!current) return;
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          replaceSession("/sign-in");
          return;
        }
        setLoadError(
          en ? "Could not load kitchen orders. Try again." : "تعذّر تحميل طلبات المطبخ. حاول مجددًا.",
        );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [en, grant.id, scope, user.id]);

  useEffect(() => {
    if (loading || busyOrderId || !orders?.some(order => order.order_status === "ready")) return;
    const timer = window.setTimeout(() => void fetchOrders(scope), 15_000);
    return () => window.clearTimeout(timer);
  }, [orders, loading, busyOrderId, fetchOrders, scope]);

  async function mutateOrder(
    orderId: string,
    path: string,
    body: object,
    successText: string,
  ) {
    if (busyOrderId) return;
    setBusyOrderId(orderId);
    setOrderFeedback(current => {
      const next = { ...current };
      delete next[orderId];
      return next;
    });
    try {
      const updated = await api<KitchenOrder>(
        `workspace/orders/${orderId}/${path}`,
        { grant_id: grant.id, ...body },
        user.id,
      );
      setOrders(current => {
        if (!current) return [updated];
        const next = current.map(item => (item.id === updated.id ? updated : item));
        if (scope === "active" || scope === "all") return next;
        return next.filter(item =>
          scope === "past"
            ? ["failed", "delivered", "rejected", "cancelled", "expired"].includes(item.order_status)
            : item.order_status === scope,
        );
      });
      setOrderFeedback(current => ({
        ...current,
        [orderId]: { kind: "notice", text: successText },
      }));
    } catch (err) {
      if (err instanceof RequestError && (err.status === 401 || err.message === "forbidden")) {
        replaceSession("/sign-in");
        return;
      }
      if (err instanceof RequestError) {
        const message =
          ERROR_MESSAGES[err.message]?.[en ? 0 : 1] ??
          (err.status === 409
            ? ERROR_MESSAGES.conflict[en ? 0 : 1]
            : en
              ? "Action failed. Check your input and try again."
              : "تعذّر تنفيذ الإجراء. تحقق من البيانات وحاول مجددًا.");
        setOrderFeedback(current => ({
          ...current,
          [orderId]: { kind: "error", text: message },
        }));
        if (err.status === 409 || err.status === 404) {
          await fetchOrders(scope);
        }
      } else {
        setOrderFeedback(current => ({
          ...current,
          [orderId]: {
            kind: "error",
            text: en ? "Connection failed. Try again." : "تعذّر الاتصال. حاول مجددًا.",
          },
        }));
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  function handleAccept(event: FormEvent<HTMLFormElement>, orderId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const raw = String(form.get("prep_time_minutes") ?? "").trim();
    const address = String(form.get("pickup_address") ?? "").trim();
    const prepTime = Number(raw);
    if (!Number.isInteger(prepTime) || prepTime < 1 || prepTime > 240) {
      setOrderFeedback(current => ({
        ...current,
        [orderId]: {
          kind: "error",
          text: ERROR_MESSAGES.invalid_prep_time[en ? 0 : 1],
        },
      }));
      return;
    }
    void mutateOrder(
      orderId,
      "accept",
      { prep_time_minutes: prepTime, pickup_address: address },
      en ? "Order accepted." : "تم قبول الطلب.",
    );
  }

  function handleDecline(event: FormEvent<HTMLFormElement>, orderId: string) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (!reason || reason.length > 500) {
      setOrderFeedback(current => ({
        ...current,
        [orderId]: {
          kind: "error",
          text: ERROR_MESSAGES.reason_required[en ? 0 : 1],
        },
      }));
      return;
    }
    void mutateOrder(
      orderId,
      "decline",
      { reason },
      en ? "Order declined." : "تم رفض الطلب.",
    );
  }

  return (
    <section className={styles.queue} data-restaurant="" aria-label={en ? "Kitchen queue" : "قائمة المطبخ"}>
      <div className={styles.header}>
        <h2>{en ? "Kitchen queue" : "قائمة طلبات المطبخ"}</h2>
        <button
          type="button"
          onClick={() => void fetchOrders(scope)}
          disabled={loading || busyOrderId !== null}
        >
          {loading ? (en ? "Refreshing…" : "جارٍ التحديث…") : en ? "Refresh" : "تحديث"}
        </button>
      </div>

      <div className={styles.filters} role="group" aria-label={en ? "Filter orders" : "تصفية الطلبات"}>
        {SCOPES.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={scope === item.id}
            onClick={() => {
              if (scope !== item.id) {
                setLoading(true);
                setLoadError("");
                setScope(item.id);
              }
            }}
          >
            {item.label[en ? 0 : 1]}
          </button>
        ))}
      </div>

      {loadError && <p role="alert">{loadError}</p>}
      {loading && !orders && <p>{en ? "Loading orders…" : "جارٍ تحميل الطلبات…"}</p>}
      {!loading && !loadError && orders && orders.length === 0 && (
        <p>{en ? "No orders in this queue." : "لا توجد طلبات في هذه القائمة."}</p>
      )}

      {orders && orders.length > 0 && (
        <ul className={styles.list}>
          {orders.map(order => {
            const feedback = orderFeedback[order.id];
            const isBusy = loading || busyOrderId === order.id;
            return (
              <li key={order.id} className={styles.order}>
                <div className={styles.orderHeader}>
                  <span className={styles.ref} dir="ltr">
                    {order.reference}
                  </span>
                  <span className={styles.meta}>
                    <time dateTime={order.created_at}>{formatTime(order.created_at, lang)}</time>
                    {" · "}
                    <bdi>
                      {order.total} {order.currency}
                    </bdi>
                  </span>
                </div>

                <div className={styles.badges}>
                  <span
                    className={`${styles.badge} ${
                      order.order_status === "ready" ? styles.badgeReady : ""
                    }`}
                  >
                    {labelFor(ORDER_STATUS_LABELS, order.order_status, en)}
                  </span>
                  <span className={styles.badge}>
                    {labelFor(DELIVERY_STATUS_LABELS, order.delivery_status, en)}
                  </span>
                  <span
                    className={`${styles.badge} ${
                      order.payment_status === "cash_due" ? styles.badgeCash : ""
                    }`}
                  >
                    {labelFor(PAYMENT_STATUS_LABELS, order.payment_status, en)}
                  </span>
                  {order.prep_time_minutes !== null && (
                    <span className={styles.badge}>
                      {en
                        ? `Prep: ${order.prep_time_minutes} min`
                        : `التحضير: ${order.prep_time_minutes} دقيقة`}
                    </span>
                  )}
                </div>

                {order.cancellation_requested_at && (
                  <div className={styles.cancellationBanner} role="alert">
                    <strong>
                      {en
                        ? "Cancellation requested (routed to operations)"
                        : "طلب إلغاء من العميل (مُحال إلى العمليات)"}
                    </strong>
                    <span dir="auto">
                      {order.cancellation_request_reason ||
                        (en ? "No reason provided." : "لم يُذكر سبب.")}
                    </span>
                    <small>{formatTime(order.cancellation_requested_at, lang)}</small>
                  </div>
                )}

                <ul className={styles.lines}>
                  {order.lines.map((line, index) => (
                    <li key={`${order.id}-${line.item_id}-${index}`} className={styles.line}>
                      <div>
                        <strong>
                          <bdi>{line.quantity}×</bdi> {line.name[lang] || line.name.en || line.name.ar}
                        </strong>
                        {line.choice_names && line.choice_names.length > 0 && (
                          <div className={styles.choices}>
                            {line.choice_names
                              .map(choice => choice[lang] || choice.en || choice.ar)
                              .join(" · ")}
                          </div>
                        )}
                      </div>
                      <bdi>
                        {line.amount} {line.currency}
                      </bdi>
                    </li>
                  ))}
                </ul>

                {order.notes && (
                  <p className={styles.note} dir="auto">
                    <strong>{en ? "Customer note: " : "ملاحظة العميل: "}</strong>
                    {order.notes}
                  </p>
                )}

                <div className={styles.destination}>
                  <span>
                    <strong>{en ? "Fulfillment: " : "التنفيذ: "}</strong>
                    {order.fulfillment_mode === "merchant"
                      ? en
                        ? "Restaurant delivery"
                        : "توصيل المطعم"
                      : en
                        ? "Platform delivery"
                        : "توصيل المنصة"}
                  </span>
                  {(order.destination.name || order.destination.address) && (
                    <span dir="auto">
                      {[order.destination.name, order.destination.address].filter(Boolean).join(" — ")}
                    </span>
                  )}
                  {order.destination.instructions && (
                    <span dir="auto">{order.destination.instructions}</span>
                  )}
                </div>

                {order.decline_reason && (
                  <p className={styles.note} dir="auto">
                    <strong>{en ? "Decline reason: " : "سبب الرفض: "}</strong>
                    {order.decline_reason}
                  </p>
                )}

                {order.order_status === "awaiting_acceptance" && (
                  <div className={styles.actions}>
                    <form
                      className={styles.actionGroup}
                      onSubmit={event => handleAccept(event, order.id)}
                      noValidate
                    >
                      <label>
                        {en ? "Prep time (minutes)" : "مدة التحضير (دقائق)"}
                        <input
                          name="prep_time_minutes"
                          type="number"
                          min={1}
                          max={240}
                          step={1}
                          defaultValue={25}
                          required
                          disabled={isBusy}
                        />
                      </label>
                      <label>
                        {en ? "Pickup address (optional)" : "عنوان الاستلام (اختياري)"}
                        <input name="pickup_address" dir="auto" maxLength={240} disabled={isBusy} />
                      </label>
                      <button
                        type="submit"
                        className={styles.primaryButton}
                        disabled={isBusy}
                      >
                        {en ? "Accept" : "قبول"}
                      </button>
                    </form>

                    <form
                      className={styles.actionGroup}
                      onSubmit={event => handleDecline(event, order.id)}
                      noValidate
                    >
                      <label>
                        {en ? "Decline reason" : "سبب الرفض"}
                        <input
                          name="reason"
                          type="text"
                          maxLength={500}
                          required
                          disabled={isBusy}
                          placeholder={en ? "Required reason" : "السبب مطلوب"}
                        />
                      </label>
                      <button
                        type="submit"
                        className={styles.declineButton}
                        disabled={isBusy}
                      >
                        {en ? "Decline" : "رفض"}
                      </button>
                    </form>
                  </div>
                )}

                {order.order_status === "accepted" && (
                  <div>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      disabled={isBusy}
                      onClick={() =>
                        void mutateOrder(
                          order.id,
                          "stage",
                          { status: "preparing" },
                          en ? "Marked as preparing." : "تم البدء بالتحضير.",
                        )
                      }
                    >
                      {en ? "Start preparing" : "بدء التحضير"}
                    </button>
                  </div>
                )}

                {order.order_status === "preparing" && (
                  <div>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      disabled={isBusy}
                      onClick={() =>
                        void mutateOrder(
                          order.id,
                          "stage",
                          { status: "ready" },
                          en ? "Marked ready for pickup." : "تم تحديد الطلب كجاهز للاستلام.",
                        )
                      }
                    >
                      {en ? "Mark ready for pickup" : "تحديد كجاهز للاستلام"}
                    </button>
                  </div>
                )}

                {order.order_status === "ready" && (
                  <p role="status">
                    {order.pickup_code && !loadError ? (
                      <>
                        {en ? "Pickup code " : "رمز الاستلام "}
                        <strong dir="ltr">{order.pickup_code}</strong>
                        {" · "}
                        {en ? "Share with the assigned driver at handoff." : "أعطه للسائق المعيّن عند تسليم الطلب."}
                      </>
                    ) : en
                      ? "Ready for pickup. Waiting for courier dispatch."
                      : "جاهز للاستلام بانتظار التوصيل."}
                  </p>
                )}

                {feedback && order.order_status !== "out_for_delivery" && (
                  <p role={feedback.kind === "error" ? "alert" : "status"}>{feedback.text}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

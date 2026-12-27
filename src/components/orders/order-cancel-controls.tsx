"use client";

import { useState } from "react";
import { api, RequestError } from "@/components/identity/api";
import type { LiveOrder } from "@/lib/live-orders";
import styles from "./live-orders.module.css";

const POST_ACCEPTANCE_STATUSES = new Set([
  "accepted",
  "preparing",
  "ready",
  "delivery_review",
  "out_for_delivery",
]);

const CONFLICT_CODES = new Set([
  "conflict",
  "invalid_transition",
  "order_expired",
  "cancellation_already_requested",
]);

const MAX_REASON_LENGTH = 500;

export type OrderCancelControlsProps = {
  order: LiveOrder;
  locale: "ar" | "en";
  onUpdated: (order: LiveOrder) => void;
  onConflict: () => void;
};

function resolveErrorMessage(err: unknown, locale: "ar" | "en"): string {
  const en = locale === "en";
  if (err instanceof RequestError) {
    if (err.message === "reason_required") {
      return en
        ? "Please enter a reason for your cancellation request."
        : "يرجى إدخال سبب لطلب الإلغاء.";
    }
    if (err.message === "order_expired") {
      return en
        ? "This order's acceptance window has expired. Refreshing latest status."
        : "انتهت مهلة قبول هذا الطلب. جارٍ تحديث الحالة.";
    }
    if (err.message === "cancellation_already_requested") {
      return en
        ? "A cancellation request is already under operations review."
        : "تم إرسال طلب إلغاء مسبقًا وهو قيد مراجعة فريق العمليات.";
    }
    if (err.status === 409) {
      return en
        ? "This order was just updated. Please review its latest status."
        : "تم تحديث حالة هذا الطلب للتو. يرجى مراجعة أحدث حالة.";
    }
    if (err.status === 401 || err.status === 403) {
      return en
        ? "Please sign in again to manage this order."
        : "يرجى تسجيل الدخول مجددًا لإدارة هذا الطلب.";
    }
    if (err.status === 404) {
      return en ? "Order not found." : "الطلب غير موجود.";
    }
    if (err.message === "invalid_payload") {
      return en
        ? "Please keep the reason under 500 characters."
        : "يرجى ألا يتجاوز السبب 500 حرف.";
    }
  }
  return en
    ? "Could not update this order right now. Please try again."
    : "تعذر تحديث هذا الطلب حاليًا. يرجى المحاولة مرة أخرى.";
}

export function OrderCancelControls({
  order,
  locale,
  onUpdated,
  onConflict,
}: OrderCancelControlsProps) {
  const en = locale === "en";
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastOrderId, setLastOrderId] = useState(order.id);

  if (order.id !== lastOrderId) {
    setLastOrderId(order.id);
    setReason("");
    setErrorMessage(null);
  }

  const canCancelDirectly = order.order_status === "awaiting_acceptance" ||
    order.order_status === "awaiting_payment";
  const isPostAcceptance = POST_ACCEPTANCE_STATUSES.has(order.order_status);

  if (!canCancelDirectly && !isPostAcceptance) {
    return null;
  }

  const encodedId = encodeURIComponent(order.id);

  if (isPostAcceptance && order.cancellation_requested_at) {
    return (
      <section className={styles.card} aria-live="polite">
        <h2 className={styles.sectionTitle}>
          {en ? "Cancellation request submitted" : "تم إرسال طلب الإلغاء"}
        </h2>
        <p className={styles.meta}>
          {en
            ? "Your request is under review by the operations team. Your order remains active until operations confirms the outcome."
            : "طلبك قيد مراجعة فريق العمليات. سيبقى طلبك ساريًا حتى يؤكد فريق العمليات القرار."}
        </p>
        {order.cancellation_request_reason ? (
          <p className={styles.meta}>
            <strong>{en ? "Reason: " : "السبب: "}</strong>
            {order.cancellation_request_reason}
          </p>
        ) : null}
      </section>
    );
  }

  const submit = async () => {
    const trimmed = reason.trim();
    if (isPostAcceptance && !trimmed) {
      setErrorMessage(
        en
          ? "Please enter a reason for your cancellation request."
          : "يرجى إدخال سبب لطلب الإلغاء.",
      );
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    const path = canCancelDirectly
      ? `account/orders/${encodedId}/cancel`
      : `account/orders/${encodedId}/cancel-request`;
    const payload = canCancelDirectly
      ? trimmed
        ? { reason: trimmed }
        : {}
      : { reason: trimmed };

    try {
      const updated = await api<LiveOrder>(path, payload);
      setReason("");
      onUpdated(updated);
    } catch (err) {
      setErrorMessage(resolveErrorMessage(err, locale));
      if (
        err instanceof RequestError &&
        (err.status === 409 || CONFLICT_CODES.has(err.message))
      ) {
        onConflict();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={styles.card}>
      <h2 className={styles.sectionTitle}>
        {canCancelDirectly
          ? en
            ? "Cancel order"
            : "إلغاء الطلب"
          : en
            ? "Request cancellation"
            : "طلب إلغاء"}
      </h2>
      <p className={styles.meta}>
        {canCancelDirectly
          ? en
            ? "You can cancel directly before the restaurant accepts this order."
            : "يمكنك إلغاء الطلب مباشرة قبل أن يقبله المطعم."
          : en
            ? "The restaurant has already accepted this order. Submitting a reason sends a cancellation request for our operations team to review."
            : "قبل المطعم هذا الطلب بالفعل. سيُرسل سبب الإلغاء كطلب ليراجعه فريق العمليات."}
      </p>

      <label
        htmlFor={`cancel-reason-${order.id}`}
        className={styles.meta}
        style={{ fontWeight: 700 }}
      >
        {canCancelDirectly
          ? en
            ? "Reason (optional)"
            : "السبب (اختياري)"
          : en
            ? "Reason (required)"
            : "السبب (مطلوب)"}
      </label>
      <textarea
        id={`cancel-reason-${order.id}`}
        value={reason}
        maxLength={MAX_REASON_LENGTH}
        rows={2}
        disabled={submitting}
        onChange={event => {
          setReason(event.target.value);
          if (errorMessage) setErrorMessage(null);
        }}
        placeholder={
          canCancelDirectly
            ? en
              ? "Add an optional note…"
              : "أضف ملاحظة اختيارية…"
            : en
              ? "Tell operations why you need to cancel…"
              : "أخبر فريق العمليات بسبب طلب الإلغاء…"
        }
        style={{
          width: "100%",
          padding: "12px 16px",
          borderRadius: "var(--radius-bb-lg)",
          border: "1px solid var(--bb-border-default)",
          background: "var(--bb-background-secondary)",
          color: "var(--bb-text-primary)",
          fontFamily: "inherit",
          fontSize: 14,
          resize: "vertical",
        }}
      />

      {errorMessage ? (
        <p
          role="alert"
          className={styles.meta}
          style={{ color: "var(--bb-status-error-text)", fontWeight: 700 }}
        >
          {errorMessage}
        </p>
      ) : null}

      <button
        type="button"
        className={styles.primaryAction}
        disabled={submitting}
        onClick={submit}
        style={
          canCancelDirectly
            ? { background: "var(--bb-action-destructive-default)", color: "var(--bb-action-destructive-foreground)" }
            : undefined
        }
      >
        {submitting
          ? en
            ? "Submitting…"
            : "جارٍ الإرسال…"
          : canCancelDirectly
            ? en
              ? "Cancel order"
              : "إلغاء الطلب"
            : en
              ? "Request cancellation"
              : "طلب إلغاء"}
      </button>
    </section>
  );
}

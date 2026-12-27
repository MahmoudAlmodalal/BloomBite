"use client";

import { useState } from "react";
import { CollectionChoices, type CollectionOptions } from "@/components/account/saved-payment-methods";
import { api } from "@/components/identity/api";
import {
  cacheOrderReceipt, clearSubmissionKey, submissionKeyForQuote, supportsApplePay,
  type LiveOrder, type PaymentMethod,
} from "@/lib/live-orders";
import styles from "./live-orders.module.css";

type Props = {
  order: LiveOrder;
  locale: "ar" | "en";
  theme: "light" | "dark";
  onUpdated: (order: LiveOrder) => void;
};

export function PaymentControls({ order, locale, theme, onUpdated }: Props) {
  const en = locale === "en";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [collection, setCollection] = useState<CollectionOptions>({});
  const awaiting = order.order_status === "awaiting_payment";
  if (!awaiting && order.payment_status !== "pending_payment") {
    return <ReturnProgress order={order} locale={locale} />;
  }

  const retries = order.payment_status === "failed"
    ? order.payment_methods?.filter(method => method !== "apple_pay" || supportsApplePay())
    : undefined;
  const labels = {
    cash_on_delivery: en ? "Cash on delivery" : "نقدًا عند الاستلام",
    electronic: en ? "Retry electronic payment" : "إعادة الدفع الإلكتروني",
    apple_pay: "Apple Pay",
  };

  async function update(method?: PaymentMethod) {
    setBusy(true);
    setError(false);
    try {
      const key = `retry:${order.id}:${order.updated_at}`;
      const body = method ? {
        payment_method: method,
        submission_key: submissionKeyForQuote(key),
        ...(method === "electronic" && collection),
      } : {};
      const response = await api<{ order: LiveOrder }>(`account/orders/${order.id}/payment`, body);
      if (method) {
        clearSubmissionKey(key);
        setCollection({});
      }
      cacheOrderReceipt(response.order);
      onUpdated(response.order);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card}>
      {awaiting && order.payment_url && /^\/api\/v1\/payments\/simulator\/[0-9a-f-]{36}$/.test(order.payment_url) && (
        <a className={styles.primaryAction} href={`${order.payment_url}?lang=${locale}&theme=${theme}`} target="_blank" rel="noopener noreferrer">
          {en ? "Continue payment" : "متابعة الدفع"}
        </a>
      )}
      {order.payment_status === "failed" ? (
        <>
          <p className={styles.meta}>
            {retries?.length
              ? en ? "Choose another payment option for this order." : "اختر طريقة دفع أخرى لهذا الطلب."
              : en ? "No payment options available. Contact support." : "لا توجد خيارات دفع متاحة. تواصل مع الدعم."}
          </p>
          {retries?.includes("electronic") &&
            <CollectionChoices en={en} value={collection} onChange={setCollection} />}
          {retries?.map(method => (
            <button className={styles.primaryAction} key={method} disabled={busy || error} onClick={() => void update(method)}>
              {labels[method]}
            </button>
          ))}
        </>
      ) : <p className={styles.meta}>
        {order.payment_url
          ? en ? "After authorization, return here and check your payment status." : "بعد تأكيد الدفع، عُد هنا للتحقق من حالة الدفع."
          : en ? "Check the latest payment status. Contact support if it remains pending." : "تحقّق من حالة الدفع وتواصل مع الدعم إذا بقيت قيد الانتظار."}
      </p>}
      <button className={styles.iconButton} disabled={busy} onClick={() => void update()}>
        {en ? "Check payment status" : "تحقق من حالة الدفع"}
      </button>
      {error && <p role="alert">
        {en ? "Could not confirm payment. Check again before retrying." : "تعذّر تأكيد الدفع. تحقّق من الحالة قبل إعادة المحاولة."}
      </p>}
    </section>
  );
}

const returnLabels = {
  pending: { en: "Pending", ar: "قيد الانتظار" },
  partial: { en: "Partially refunded", ar: "مسترد جزئيًا" },
  completed: { en: "Completed", ar: "مكتمل" },
  failed: { en: "Failed", ar: "تعذّر الاسترداد" },
};

export function ReturnProgress({ order, locale }: Pick<Props, "order" | "locale">) {
  const en = locale === "en";
  return order.returns?.map(item => (
    <p key={item.created_at} className={styles.meta}>
      {item.kind === "cash"
        ? en ? "Cash reimbursement" : "تعويض نقدي"
        : en ? "Electronic refund" : "استرداد إلكتروني"}
      {" · "}{returnLabels[item.status][locale]}{" · "}
      <strong dir="ltr">{item.amount} {item.currency}</strong>
      {item.status === "failed" && (en ? " — Contact support with your order reference." : " — تواصل مع الدعم وأرفق رقم الطلب.")}
    </p>
  ));
}

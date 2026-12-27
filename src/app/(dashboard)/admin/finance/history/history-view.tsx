"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import {
  deliveryStatusLabel, orderStatusLabel, paymentStatusLabel,
  type OrderStatus, type DeliveryStatus, type PaymentStatus,
} from "@/lib/live-orders";
import { RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { DetailGrid, LtrValue, Money, StatusBadge } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import dashboardStyles from "@/components/dashboard/dashboard.module.css";

type StaffFinanceHistoryResponse = components["schemas"]["StaffFinanceHistoryResponse"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function errorMessageFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+(?:\+00:00|Z)$/, "Z");
}

function withLegacyParam(href: string): string {
  const [path, query = ""] = href.split("?");
  const sp = new URLSearchParams(query);
  sp.set("legacy", "1");
  return `${path}?${sp.toString()}`;
}

export const historyLabels: Record<string, [string, string]> = {
  driver: ["Driver", "السائق"], customer: ["Customer", "العميل"],
  restaurant: ["Restaurant", "المطعم"], platform: ["Platform", "المنصة"],
  system: ["System", "النظام"], electronic: ["Electronic payment", "دفع إلكتروني"],
  cash_on_delivery: ["Cash on delivery", "الدفع عند الاستلام"], apple_pay: ["Apple Pay", "Apple Pay"],
  capture: ["Capture", "تحصيل"], refund: ["Refund", "استرداد"],
  completed: ["Completed", "مكتمل"], pending: ["Pending", "قيد الانتظار"],
  failed: ["Failed", "تعذّر التنفيذ"], placed: ["Order placed", "تم تسجيل الطلب"],
  restaurant_owner: ["Restaurant owner", "مالك المطعم"],
  restaurant_manager: ["Restaurant manager", "مدير المطعم"],
  restaurant_kitchen: ["Kitchen", "المطبخ"],
  platform_operations: ["Operations", "فريق العمليات"],
  payment_confirmed: ["Payment confirmed", "تم تأكيد الدفع"],
  cash_selected: ["Cash selected", "تم اختيار الدفع نقدًا"],
  stage_preparing: ["Preparation started", "بدأ التحضير"],
  stage_ready: ["Ready for pickup", "جاهز للاستلام"],
  picked_up: ["Picked up", "تم الاستلام"],
  cancellation_requested: ["Cancellation requested", "طُلب الإلغاء"],
  delivery_reported: ["Delivery issue reported", "تم الإبلاغ عن مشكلة توصيل"],
  ops_cancelled: ["Cancelled by operations", "ألغاه فريق العمليات"],
  delivery_failed: ["Delivery failed", "تعذّر التوصيل"],
  delivery_retry: ["Delivery retry", "إعادة محاولة التوصيل"],
  created: ["Payment initiated", "بدأت محاولة الدفع"],
  lookup: ["Payment check", "التحقق من الدفع"],
  callback: ["Provider notification", "إشعار مزوّد الدفع"],
  mismatch: ["Mismatch", "النتيجة غير متطابقة"],
  timeout: ["Timed out", "انتهت المهلة"],
  paid: ["Paid", "مدفوع"],
  refunded: ["Refunded", "تم الاسترداد"],
  sale: ["Sale", "بيع"], adjustment: ["Adjustment", "تسوية"],
  not_delivered: ["Not delivered", "لم يتم التسليم"],
  missing_snapshot: ["Terms snapshot missing", "لقطة الشروط مفقودة"],
  no_approved_terms: ["No approved terms", "لا توجد شروط معتمدة"],
  payout_evidence_missing: ["Payout evidence missing", "إثبات التحويل مفقود"],
  clearance_missing: ["Clearance missing", "سجل التحقق مفقود"],
  disputed: ["Disputed", "متنازع عليه"],
  cash_unverified: ["Cash unverified", "لم يُتحقق من النقد"],
  provider_unverified: ["Provider unverified", "لم يُتحقق من الدفع الإلكتروني"],
  ledger_unposted: ["Not yet posted", "لم يُرحّل القيد"],
  needs_review: ["Needs provider review", "بحاجة لمراجعة المزوّد"],
  sale_order_mismatch: ["Sale/order mismatch", "عدم تطابق البيع مع الطلب"],
  unbalanced_entry: ["Unbalanced entry", "قيد غير متوازن"],
};

export function historyLabel(value: string, en: boolean): string {
  return historyLabels[value]?.[en ? 0 : 1] ?? orderStatusLabel(value as OrderStatus, en ? "en" : "ar");
}

export function HistoryView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, en, scopeKey } = useAdminShell();
  const locale = en ? "en" : "ar";
  function label(value: string) {
    return historyLabel(value, en);
  }
  const orderInputId = useId();

  const orderParam = (searchParams.get("order") ?? "").trim();
  const [reloadTick, setReloadTick] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "not_found" | "error">(
    "loading",
  );
  const [payload, setPayload] = useState<StaffFinanceHistoryResponse | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!orderParam) return;

    const controller = new AbortController();
    let active = true;

    async function load() {
      setPhase("loading");
      setErrorCode(undefined);
      try {
        const { data, error, response } = await client.GET("/staff/finance-history", {
          params: { query: { order: orderParam } },
          headers: { "X-Identity-ID": String(session.id) },
          signal: controller.signal,
        });
        if (!active) return;
        if (!response.ok) {
          throw new RequestError(response.status, errorMessageFromBody(error));
        }
        if (!data) {
          throw new Error("Unexpected response");
        }
        setPayload(data);
        setPhase("ready");
      } catch (err) {
        if (!active || isAbortError(err)) return;
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          setErrorCode(err.message);
          setPhase("denied");
          return;
        }
        if (err instanceof RequestError && err.status === 404) {
          setErrorCode(err.message);
          setPhase("not_found");
          return;
        }
        setErrorCode(err instanceof RequestError ? err.message : "unavailable");
        setPhase("error");
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [orderParam, reloadTick, scopeKey, session.id]);

  const effectivePhase = orderParam ? phase : "idle";
  const activePayload = orderParam && phase === "ready" ? payload : null;

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = String(new FormData(event.currentTarget).get("order") ?? "").trim();
    router.push(
      cleaned ? `/admin/finance/history?order=${encodeURIComponent(cleaned)}` : "/admin/finance/history",
    );
  }

  const legacyHref = withLegacyParam(
    activePayload?.links.legacy_history ??
      (orderParam
        ? `/api/v1/staff/console/finance-history?order=${encodeURIComponent(orderParam)}`
        : "/api/v1/staff/console/finance-history"),
  );

  return (
    <div className={shellStyles.stack}>
      <header className={dashboardStyles.pageHeader}>
        <div className={dashboardStyles.pageHeaderCopy}>
          <h1 className={dashboardStyles.pageTitle}>
            {activePayload ? (
              <>
                <LtrValue mono>{activePayload.order.reference}</LtrValue>
                {" · "}
                <Money value={activePayload.order.total} currency={activePayload.order.currency} size="lg" />
              </>
            ) : en ? (
              "Finance history"
            ) : (
              "السجل المالي"
            )}
          </h1>
          <p className={dashboardStyles.pageSubtitle}>
            {en
              ? "Trace order status transitions, payment events, and cash reimbursements without exposing private contact details."
              : "تتبّع تحوّلات حالة الطلب وأحداث الدفع والمبالغ النقدية المستردة دون كشف بيانات الاتصال الخاصة."}
          </p>
        </div>
        <div className={dashboardStyles.pageActions}>
          {activePayload?.can_view_ledger && (
            <Link
              className={shellStyles.utilityLink}
              href={`/admin/finance/ledger?reference=${encodeURIComponent(activePayload.order.reference)}`}
            >
              {en ? "Trace in ledger" : "تتبّع في الدفتر"}
            </Link>
          )}
          <a className={shellStyles.utilityLink} href={legacyHref}>
            {en ? "Legacy console" : "الواجهة السابقة"}
          </a>
        </div>
      </header>

      <FilterBar
        key={orderParam}
        ariaLabel={en ? "Look up order finance history" : "البحث في السجل المالي للطلب"}
        applyLabel={en ? "Load history" : "عرض السجل"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={effectivePhase === "loading"}
        onSubmit={handleLookup}
        onReset={() => router.push("/admin/finance/history")}
      >
        <FilterField id={orderInputId} label={en ? "Order UUID" : "معرّف الطلب (UUID)"}>
          <input
            id={orderInputId}
            name="order"
            type="text"
            dir="ltr"
            defaultValue={orderParam}
            placeholder="00000000-0000-0000-0000-000000000000"
          />
        </FilterField>
      </FilterBar>

      {effectivePhase === "idle" && (
        <EmptyState
          title={en ? "Enter an order UUID" : "أدخل معرّف الطلب"}
          description={
            en
              ? "Open a link from the finance ledger or paste an order UUID to inspect its history."
              : "افتح رابطًا من دفتر المالية أو أدخل معرّف الطلب للاطلاع على سجله المالي."
          }
        />
      )}

      {effectivePhase === "loading" && (
        <LoadingState label={en ? "Loading finance history…" : "جارٍ تحميل السجل المالي…"} rows={4} />
      )}

      {effectivePhase === "denied" && (
        <AccessDeniedState
          title={en ? "Finance or reconciliation access required" : "صلاحية المالية أو المطابقة مطلوبة"}
          code={errorCode}
          description={
            en
              ? "Your current staff grant cannot inspect order financial histories."
              : "لا تتيح صلاحياتك الحالية عرض السجل المالي للطلبات."
          }
        />
      )}

      {effectivePhase === "not_found" && (
        <EmptyState
          title={en ? "Order not found" : "الطلب غير موجود"}
          description={
            en
              ? "No order matched this UUID. Check the link and try again."
              : "لم يُعثر على طلب بهذا المعرّف. تحقّق من الرابط وأعد المحاولة."
          }
        />
      )}

      {effectivePhase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load finance history" : "تعذّر تحميل السجل المالي"}
          errorCode={errorCode}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setReloadTick(t => t + 1)}
        />
      )}

      {effectivePhase === "ready" && activePayload && (
        <>
          <DetailGrid
            title={en ? "Order summary" : "ملخص الطلب"}
            columns={3}
            items={[
              {
                key: "restaurant",
                label: en ? "Restaurant" : "المطعم",
                value: en ? activePayload.order.restaurant_name_en : activePayload.order.restaurant_name_ar,
              },
              {
                key: "order_status",
                label: en ? "Order status" : "حالة الطلب",
                value: <bdi>{orderStatusLabel(activePayload.order.order_status as OrderStatus, locale)}</bdi>,
              },
              {
                key: "delivery_status",
                label: en ? "Delivery status" : "حالة التوصيل",
                value: <bdi>{deliveryStatusLabel(activePayload.order.delivery_status as DeliveryStatus, locale)}</bdi>,
              },
              {
                key: "payment_method",
                label: en ? "Payment method" : "طريقة الدفع",
                value: <bdi>{label(activePayload.order.payment_method)}</bdi>,
              },
              {
                key: "payment_status",
                label: en ? "Payment status" : "حالة الدفع",
                value: <bdi>{paymentStatusLabel(activePayload.order.payment_status as PaymentStatus, locale)}</bdi>,
              },
              {
                key: "totals",
                label: en ? "Subtotal / Fee / Discount / Total" : "المجموع / الرسوم / الخصم / الإجمالي",
                value: (
                  <div className={shellStyles.metaRow}>
                    <Money value={activePayload.order.subtotal} currency={activePayload.order.currency} />
                    <Money value={activePayload.order.fee} currency={activePayload.order.currency} />
                    <Money value={activePayload.order.discount} currency={activePayload.order.currency} />
                    <Money value={activePayload.order.total} currency={activePayload.order.currency} />
                  </div>
                ),
              },
            ]}
          />

          <section id="order" className={dashboardStyles.surfaceCard}>
            <div className={dashboardStyles.cardHeader}>
              <h2 className={dashboardStyles.cardTitle}>
                {en ? "Order history" : "سجل الطلب"}
              </h2>
              {activePayload.order_events_truncated && (
                <p className={dashboardStyles.cardDescription}>
                  {en ? "Showing the first 200 events." : "عرض أول 200 حدث."}
                </p>
              )}
            </div>
            {activePayload.order_events.length === 0 ? (
              <p className={dashboardStyles.cardDescription}>
                {en ? "No order events recorded." : "لا توجد أحداث مسجّلة للطلب."}
              </p>
            ) : (
              <ol className={shellStyles.detailList}>
                {activePayload.order_events.map(event => (
                  <li key={event.id} className={shellStyles.detailListItem}>
                    <div className={shellStyles.metaRow}>
                      <LtrValue mono>{formatUtcTimestamp(event.created_at)}</LtrValue>
                      <bdi>{label(event.event_type)}</bdi>
                      <StatusBadge tone="info">{orderStatusLabel(event.to_status as OrderStatus, locale)}</StatusBadge>
                      {event.actor_role && <bdi>{label(event.actor_role)}</bdi>}
                    </div>
                    {event.reason && <p className={dashboardStyles.cardDescription}>{event.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section id="payments" className={dashboardStyles.surfaceCard}>
            <div className={dashboardStyles.cardHeader}>
              <h2 className={dashboardStyles.cardTitle}>
                {en ? "Payment history" : "سجل الدفع"}
              </h2>
              <p className={dashboardStyles.cardDescription}>
                <bdi>{label(activePayload.order.payment_method)}</bdi>
                {" · "}
                <bdi>{paymentStatusLabel(activePayload.order.payment_status as PaymentStatus, locale)}</bdi>
              </p>
            </div>
            {activePayload.payment_events_truncated && (
              <p className={dashboardStyles.cardDescription}>
                {en ? "Showing the first 200 payment events." : "عرض أول 200 حدث دفع."}
              </p>
            )}
            {activePayload.payment_events.length === 0 && activePayload.cash_reimbursements.length === 0 ? (
              <p className={dashboardStyles.cardDescription}>
                {en ? "No payment or reimbursement events recorded." : "لا توجد أحداث دفع أو استرداد نقدي."}
              </p>
            ) : (
              <ol className={shellStyles.detailList}>
                {activePayload.payment_events.map(event => (
                  <li key={`pay-${event.id}`} className={shellStyles.detailListItem}>
                    <div className={shellStyles.metaRow}>
                      <LtrValue mono>{formatUtcTimestamp(event.created_at)}</LtrValue>
                      <bdi>{label(event.kind)}</bdi>
                      <StatusBadge tone={event.needs_review ? "warning" : "neutral"}>
                        {label(event.outcome)}
                      </StatusBadge>
                      <Money value={event.amount} currency={event.currency} />
                      <LtrValue mono>{`#${event.attempt_suffix}`}</LtrValue>
                      {event.masked_reference && <LtrValue mono>{event.masked_reference}</LtrValue>}
                      {event.refund_suffix && <LtrValue mono>{`R#${event.refund_suffix}`}</LtrValue>}
                    </div>
                  </li>
                ))}
                {activePayload.cash_reimbursements.map(item => (
                  <li key={`cash-${item.id}`} className={shellStyles.detailListItem}>
                    <div className={shellStyles.metaRow}>
                      <LtrValue mono>{formatUtcTimestamp(item.created_at)}</LtrValue>
                      <LtrValue mono>{item.claim}</LtrValue>
                      <StatusBadge tone="info">{label(item.status)}</StatusBadge>
                      <Money value={item.amount} currency={item.currency} />
                    </div>
                    {item.reason && <p className={dashboardStyles.cardDescription}>{item.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
            {activePayload.cash_reimbursements_truncated && (
              <p className={dashboardStyles.cardDescription}>
                {en ? "Showing the first 100 cash reimbursements." : "عرض أول 100 عملية استرداد نقدي."}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

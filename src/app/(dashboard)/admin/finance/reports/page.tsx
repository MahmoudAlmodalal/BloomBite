"use client";

import Link from "next/link";
import { paymentStatusLabel, type PaymentStatus } from "@/lib/live-orders";
import { useRouter, useSearchParams } from "next/navigation";
import createClient from "openapi-fetch";
import { Suspense, useEffect, useState } from "react";
import type { components, paths } from "@/lib/api.generated";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { DataTable, FilterBar, FilterField, LtrValue, Money, StatusBadge } from "@/components/dashboard";
import { historyLabel } from "@/components/dashboard/finance-labels";
import { AccessDeniedState, ErrorRetryState, LoadingState } from "@/components/dashboard/feedback";
import styles from "@/components/dashboard/shell-views.module.css";
import base from "@/components/dashboard/dashboard.module.css";

const client = createClient<paths>({ baseUrl: "/api/v1", cache: "no-store" });
type Report = components["schemas"]["FinancePerfResponse"];
const route = "/admin/finance/reports";
const fields = {
  start: ["From (UTC)", "من (UTC)"], end: ["Until (UTC)", "حتى (UTC)"],
  currency: ["Currency", "العملة"], restaurant_id: ["Restaurant ID", "معرّف المطعم"],
  reference: ["Order reference", "مرجع الطلب"], order_id: ["Order ID", "معرّف الطلب"],
};
const amounts = {
  gross_sales: ["Gross sales", "إجمالي المبيعات"],
  cancellation_amount: ["Cancellations", "الإلغاءات"],
  refunds: ["Refunds", "المبالغ المستردة"],
  adjustments: ["Adjustments", "التسويات"],
  commission: ["Commission", "العمولة"],
  restaurant_payable: ["Restaurant payable", "مستحقات المطعم"],
  platform_revenue: ["Platform revenue", "إيرادات المنصة"],
  driver_earnings: ["Driver earnings", "أرباح السائق"],
  paid_out: ["Paid out", "المدفوع"],
  outstanding_balance: ["Outstanding", "الرصيد المتبقي"],
  eligible_balance: ["Eligible balance", "الرصيد المؤهل"],
  held_amount: ["Held", "المعلّق"],
  unposted_held_amount: ["Unposted held", "المعلّق غير المرحّل"],
};

type Bucket = components["schemas"]["FinancePerfBucket"];

function Metric({ row, field, currency }: { row: Bucket; field: keyof typeof amounts; currency: string }) {
  const count = field === "gross_sales" ? row.delivered_order_count :
    field === "cancellation_amount" ? row.cancellation_count : null;
  return <><Money value={row[field]} currency={currency} />
    {count !== null && <LtrValue> ({count})</LtrValue>}</>;
}

function Reconciliation({ row, en }: { row: Bucket; en: boolean }) {
  const result = row.reconciliation;
  if (!result.math_balanced) return <StatusBadge tone="error">{en ? "Mismatch" : "فارق"}</StatusBadge>;
  if (result.has_exceptions) return <StatusBadge tone="warning">
    {en ? "Exceptions" : "استثناءات"} <LtrValue>({result.exception_count})</LtrValue>
  </StatusBadge>;
  return <StatusBadge tone="success">{en ? "Balanced" : "متوازن"}</StatusBadge>;
}

const exceptionLabels = {
  unposted_delivered: ["Unposted delivery", "توصيل غير مرحّل"],
  held_ledger_entry: ["Held entry", "قيد معلّق"],
  payment_review: ["Payment review", "مراجعة الدفع"],
  failed_delivery: ["Failed delivery", "تعذّر التوصيل"],
  amount_mismatch: ["Amount mismatch", "فارق في المبلغ"],
  ledger_imbalance: ["Ledger imbalance", "عدم توازن الدفتر"],
};

function Performance() {
  const { en, scopeKey, session, reads, overview, reload } = useAdminShell();
  const search = useSearchParams();
  const router = useRouter();
  const query = new URLSearchParams();
  for (const field of Object.keys(fields)) {
    const value = search.get(field);
    if (value) query.set(field, value);
  }
  const encoded = query.toString();
  const key = scopeKey + ":" + encoded;
  const [result, setResult] = useState<{ key: string; data?: Report; status?: number }>();
  const [attempt, retry] = useState(0);
  const allowed = overview.capabilities.can_manage;
  const lang = en ? 0 : 1;
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    reads.read(scopeKey, "performance:" + encoded, async signal => {
      const { data, response } = await client.GET("/staff/performance", {
        params: { query: Object.fromEntries(new URLSearchParams(encoded)) },
        headers: { "X-Identity-ID": String(session.id) }, signal,
      });
      return { key, data, status: response.status };
    }, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      if (value.status === 401) reload();
      else setResult(value);
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, status: 503 });
    });
    return () => controller.abort();
  }, [allowed, reads, encoded, key, scopeKey, session.id, reload, attempt]);

  const active = result?.key === key ? result : undefined;
  if (!allowed || active?.status === 403) {
    return <AccessDeniedState title={en ? "Administrator access required" : "مطلوب إذن المسؤول"} code="403" />;
  }
  const data = active?.data;
  const period = new URLSearchParams(query);
  period.delete("order_id");
  period.delete("reference");
  const drill = (params: Record<string, string>) =>
    route + "?" + new URLSearchParams({ ...Object.fromEntries(period), ...params });
  const order = data?.order_detail;
  const label = (value: string) => historyLabel(value, en);
  const payout = (row: { payout_eligible: boolean; hold_reason: string }) =>
    row.payout_eligible ? (en ? "Eligible" : "مؤهل") : label(row.hold_reason) || (en ? "Held" : "معلّق");
  return <div className={styles.stack}>
    <h1 className={base.pageTitle}>{en ? "Financial performance" : "الأداء المالي"}</h1>
    <FilterBar key={encoded} applyLabel={en ? "Apply" : "تطبيق"} clearLabel={en ? "Clear" : "مسح"}
      onReset={() => router.push(route)}
      onSubmit={event => {
        const next = new URLSearchParams();
        for (const [field, value] of new FormData(event.currentTarget)) {
          if (String(value).trim()) next.set(field, String(value).trim());
        }
        router.push(route + "?" + next);
      }}>
      {Object.entries(fields).map(([field, labels]) =>
        <FilterField key={field} label={labels[lang]} id={field}>
          <input id={field} name={field} dir="ltr" defaultValue={query.get(field) ?? ""}
            placeholder={field === "start" || field === "end" ? "YYYY-MM-DD" : undefined} />
        </FilterField>)}
    </FilterBar>
    {!active ? <LoadingState label={en ? "Loading report…" : "جارٍ تحميل التقرير…"} /> :
      !data ? <ErrorRetryState title={active.status === 400 || active.status === 404
        ? (en ? "Check the period and references" : "تحقق من الفترة والمراجع")
        : (en ? "Report unavailable" : "التقرير غير متاح")}
        errorCode={String(active.status)} retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={() => { setResult(undefined); retry(i => i + 1); }} /> :
      <>
        <div className={styles.compactActions}>
          <LtrValue>{data.period.start} – {data.period.end}</LtrValue>
          <a className={styles.utilityLink} href={data.export_url} download>{en ? "Download JSON" : "تنزيل JSON"}</a>
          <a className={styles.utilityLink} href={data.legacy_url}>{en ? "Legacy report" : "التقرير السابق"}</a>
        </div>
        {Object.entries(data.totals_by_currency).map(([currency, totals]) =>
          <section className={base.surfaceCard} key={currency}>
            <h2><LtrValue>{currency}</LtrValue></h2>
            <p>{en ? "Reconciliation" : "المطابقة"} <Reconciliation en={en} row={totals} /></p>
            {Object.entries(amounts).map(([field, labels]) =>
              <p key={field}>{labels[lang]} <Metric row={totals} field={field as keyof typeof amounts} currency={currency} /></p>)}
          </section>)}
        <DataTable caption={en ? "Restaurants" : "المطاعم"} rows={data.rows} wide
          emptyState={<p>{en ? "No results for this period" : "لا توجد نتائج لهذه الفترة"}</p>}
          getRowKey={r => r.restaurant_id + r.currency} columns={[
            { key: "restaurant", header: fields.restaurant_id[lang], cell: r =>
              <Link className={styles.utilityLink} href={drill({ restaurant_id: r.restaurant_id, currency: r.currency })}>
                {r.restaurant_name[en ? "en" : "ar"] || r.restaurant_slug}</Link> },
            ...Object.entries(amounts).map(([field, labels]) => ({
              key: field, header: labels[lang], cell: (r: Report["rows"][number]) =>
                <Metric row={r} field={field as keyof typeof amounts} currency={r.currency} />,
            })),
            { key: "reconciliation", header: en ? "Reconciliation" : "المطابقة",
              cell: r => <Reconciliation row={r} en={en} /> },
          ]} />
        {data.restaurant_detail && <section className={base.surfaceCard}>
          <h2>{en ? "Restaurant orders" : "طلبات المطعم"}</h2>
          {data.restaurant_detail.orders.map(r => <article key={r.order_id}>
            <Link className={styles.utilityLink} href={drill({ order_id: r.order_id })}><LtrValue>{r.reference}</LtrValue></Link>
            <p>{label(r.order_status)} · {label(r.payment_method)} · <Money value={r.total} currency={r.currency} /></p>
            <p>{amounts.commission[lang]} <Money value={r.commission} currency={r.currency} /> ·{" "}
              {amounts.restaurant_payable[lang]} <Money value={r.restaurant_payable} currency={r.currency} /></p>
            <p>{payout(r)} {r.needs_payment_review && exceptionLabels.payment_review[lang]}{" "}
              <LtrValue>{r.event_timestamp}</LtrValue></p>
          </article>)}
        </section>}
        {data.exceptions.length > 0 && <section className={base.surfaceCard}>
          <h2>{en ? "Exceptions" : "الاستثناءات"}</h2>
          {data.exceptions.map((r, i) => <p key={i}>
            <Link className={styles.utilityLink} href={drill({ order_id: r.order_id })}><LtrValue>{r.order_reference}</LtrValue></Link>
            {" "}{exceptionLabels[r.code][lang]} {label(r.reason)} <LtrValue>{r.entry_reference}</LtrValue>{" "}
            <Money value={r.amount} currency={r.currency} />
          </p>)}
        </section>}
        {order && <section className={base.surfaceCard}>
          <h2><LtrValue>{order.order.reference}</LtrValue></h2>
          <Money value={order.order.total} currency={order.order.currency} />
          <p>{label(order.order.order_status)} · {paymentStatusLabel(order.order.payment_status as PaymentStatus, en ? "en" : "ar")} · {payout(order.order)}</p>
          {order.order.terms_snapshot?.commission_rate_percent && <p>{en ? "Frozen commission" : "العمولة عند الطلب"}{" "}
            <LtrValue>{order.order.terms_snapshot.commission_rate_percent}%</LtrValue></p>}
          <h3>{en ? "Order timeline" : "سجل الطلب"}</h3>
          {order.order_events.map((r, i) => <p key={i}><LtrValue>{r.created_at}</LtrValue>{" "}
            {label(r.event_type)} · {label(r.actor_role)} · {label(r.to_status)} {r.reason}</p>)}
          <h3>{en ? "Payment events" : "أحداث الدفع"}</h3>
          {order.payment_attempts.map(r => <p key={r.id}><LtrValue>{r.masked_reference}</LtrValue>{" "}
            {label(r.status)} <Money value={r.amount} currency={r.currency} /></p>)}
          {order.payment_events.map(r => <p key={r.id}><LtrValue>{r.created_at}</LtrValue>{" "}
            {label(r.kind)} · {label(r.outcome)} {r.needs_review && exceptionLabels.payment_review[lang]}</p>)}
          {order.refunds.map(r => <p key={r.id}><LtrValue>{r.created_at}</LtrValue>{" "}
            {amounts.refunds[lang]} · {label(r.status)} <Money value={r.amount} currency={order.order.currency} /></p>)}
          <h3>{en ? "Ledger entries" : "قيود الدفتر"}</h3>
          {order.ledger_entries.map(r => <article key={r.id}>
            <p><LtrValue>{r.posted_at}</LtrValue> {label(r.kind)} · <LtrValue>{r.reference}</LtrValue>{" "}
              {r.in_period ? (en ? "In period" : "ضمن الفترة") : (en ? "Outside period" : "خارج الفترة")}</p>
            <p>{en ? "Cash" : "نقدًا"} <Money value={r.cash} currency={r.currency} /> ·{" "}
              {en ? "Processor" : "مزوّد الدفع"} <Money value={r.processor} currency={r.currency} /></p>
            <p>{amounts.restaurant_payable[lang]} <Money value={r.restaurant} currency={r.currency} /> ·{" "}
              {amounts.platform_revenue[lang]} <Money value={r.platform} currency={r.currency} /> ·{" "}
              {amounts.driver_earnings[lang]} <Money value={r.driver_amount} currency={r.currency} /> ·{" "}
              {amounts.commission[lang]} <Money value={r.commission} currency={r.currency} /></p>
          </article>)}
          <Link className={styles.utilityLink} href={drill({ restaurant_id: order.order.restaurant_id, currency: order.order.currency })}>
            {en ? "Restaurant orders" : "طلبات المطعم"}</Link>
          <Link className={styles.utilityLink} href={"/admin/payments?reference=" + encodeURIComponent(order.order.reference)}>
            {en ? "Payment timeline" : "سجل الدفع"}</Link>
          <Link className={styles.utilityLink} href={"/admin/orders?order_id=" + order.order.order_id}>{en ? "Open timeline" : "عرض سجل الطلب"}</Link>
        </section>}
      </>}
  </div>;
}

export default function ReportsPage() {
  return <Suspense><Performance /></Suspense>;
}

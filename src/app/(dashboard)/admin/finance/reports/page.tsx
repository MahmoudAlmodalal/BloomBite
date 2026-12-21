"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import createClient from "openapi-fetch";
import { Suspense, useEffect, useState } from "react";
import type { components, paths } from "@/lib/api.generated";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { DataTable, FilterBar, FilterField, LtrValue, Money } from "@/components/dashboard";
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
  refunds: ["Refunds", "المبالغ المستردة"],
  adjustments: ["Adjustments", "التسويات"],
  commission: ["Commission", "العمولة"],
  restaurant_payable: ["Restaurant payable", "مستحقات المطعم"],
  platform_revenue: ["Platform revenue", "إيرادات المنصة"],
  driver_earnings: ["Driver earnings", "أرباح السائق"],
  paid_out: ["Paid out", "المدفوع"],
  outstanding_balance: ["Outstanding", "الرصيد المتبقي"],
  held_amount: ["Held", "المعلّق"],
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
            <h2>{currency}</h2>
            {Object.entries(amounts).map(([field, labels]) =>
              <p key={field}>{labels[lang]} <Money value={totals[field as keyof typeof amounts]} currency={currency} /></p>)}
          </section>)}
        <DataTable caption={en ? "Restaurants" : "المطاعم"} rows={data.rows} wide
          emptyState={<p>{en ? "No results for this period" : "لا توجد نتائج لهذه الفترة"}</p>}
          getRowKey={r => r.restaurant_id + r.currency} columns={[
            { key: "restaurant", header: fields.restaurant_id[lang], cell: r =>
              <Link className={styles.utilityLink} href={drill({ restaurant_id: r.restaurant_id, currency: r.currency })}>
                {r.restaurant_name[en ? "en" : "ar"] || r.restaurant_slug}</Link> },
            ...Object.entries(amounts).map(([field, labels]) => ({
              key: field, header: labels[lang], cell: (r: Report["rows"][number]) =>
                <Money value={r[field as keyof typeof amounts]} currency={r.currency} />,
            })),
          ]} />
        {data.restaurant_detail && <section className={base.surfaceCard}>
          <h2>{en ? "Restaurant orders" : "طلبات المطعم"}</h2>
          {data.restaurant_detail.orders.map(r => <p key={r.order_id}>
            <Link className={styles.utilityLink} href={drill({ order_id: r.order_id })}>{r.reference}</Link>
            {" "}<Money value={r.total} currency={r.currency} /> {r.order_status} {r.hold_reason}
          </p>)}
        </section>}
        {data.exceptions.length > 0 && <section className={base.surfaceCard}>
          <h2>{en ? "Exceptions" : "الاستثناءات"}</h2>
          {data.exceptions.map((r, i) => <p key={i}>
            <Link className={styles.utilityLink} href={drill({ order_id: r.order_id })}>{r.order_reference}</Link>
            {" "}{r.code} {r.reason} <Money value={r.amount} currency={r.currency} />
          </p>)}
        </section>}
        {order && <section className={base.surfaceCard}>
          <h2><LtrValue>{order.order.reference}</LtrValue></h2>
          <Money value={order.order.total} currency={order.order.currency} />
          {order.order_events.map((r, i) => <p key={i}><LtrValue>{r.created_at}</LtrValue> {r.to_status} {r.reason}</p>)}
          {order.payment_attempts.map(r => <p key={r.id}>{r.masked_reference} {r.status} <Money value={r.amount} currency={r.currency} /></p>)}
          {order.ledger_entries.map(r => <p key={r.id}>{r.kind} <LtrValue>{r.reference}</LtrValue> <Money value={r.restaurant} currency={r.currency} /></p>)}
          <Link className={styles.utilityLink} href={"/admin/orders?order_id=" + order.order.order_id}>{en ? "Open timeline" : "عرض سجل الطلب"}</Link>
        </section>}
      </>}
  </div>;
}

export default function ReportsPage() {
  return <Suspense><Performance /></Suspense>;
}

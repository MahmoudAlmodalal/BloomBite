"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import { useWorkspaceShell, AccessDeniedState, DataTable, FilterBar, FilterField,
  LoadingState, ErrorRetryState, LtrValue, Money } from "@/components/dashboard";
import base from "@/components/dashboard/dashboard.module.css";
import styles from "@/components/dashboard/shell-views.module.css";

const client = createClient<paths>({ baseUrl: "/api/v1", cache: "no-store" });
type Statement = components["schemas"]["RestaurantStatementList"] | components["schemas"]["RestaurantStatementDetail"];
const route = "/workspace/statements";
const labels = {
  start: ["Start (UTC)", "البداية (UTC)"],
  end: ["End (UTC exclusive)", "النهاية غير المشمولة (UTC)"],
  currency: ["Currency", "العملة"],
  reference: ["Order reference", "مرجع الطلب"],
};

function StatementPage() {
  const { session, activeGrant, en } = useWorkspaceShell();
  const params = useSearchParams();
  const router = useRouter();
  const query = new URLSearchParams();
  for (const name of [...Object.keys(labels), "page", "order_id", "restaurant_id"]) {
    const value = params.get(name);
    if (value) query.set(name, value);
  }
  const encoded = query.toString();
  const allowed = activeGrant.role === "restaurant" && ["owner", "manager"].includes(activeGrant.member_role);
  const key = session.id + ":" + activeGrant.id + ":" + encoded;
  const [state, setState] = useState<{ key: string; data?: Statement; status: number }>();
  const [retry, bump] = useState(0);
  useEffect(() => {
    if (!allowed) return;
    const abort = new AbortController();
    client.GET("/workspace/statements", {
      params: {
        query: { ...Object.fromEntries(new URLSearchParams(encoded)), grant_id: activeGrant.id, format: "json" },
        header: { "X-Identity-ID": session.id },
      },
      signal: abort.signal,
    }).then(({ response, data }) => {
      if (abort.signal.aborted) return;
      if (response.status === 401) window.location.replace("/sign-in?returnTo=%2Fworkspace%2Fstatements");
      else setState({ key, status: response.status, data: typeof data === "object" ? data : undefined });
    }).catch(() => {
      if (!abort.signal.aborted) setState({ key, status: 503 });
    });
    return () => abort.abort();
  }, [key, encoded, allowed, session.id, activeGrant.id, retry]);
  const current = state?.key === key ? state : null;
  if (!allowed || current?.status === 403) {
    return <AccessDeniedState title={en ? "Statement access denied" : "لا تملك صلاحية عرض الكشف"} code="403" />;
  }
  const data = current?.data;
  const rows = data && ("rows" in data ? data.rows : data.entries);
  const list = new URLSearchParams(query);
  list.delete("order_id");
  list.delete("reference");
  const drill = (id: string) => route + "?" + new URLSearchParams({ ...Object.fromEntries(list), order_id: id });
  const lang = en ? 0 : 1;
  return <div className={styles.stack}>
    <h1 className={base.pageTitle}>{en ? "Restaurant statements" : "كشوف حساب المطعم"}</h1>
    <FilterBar key={key} applyLabel={en ? "Apply" : "تطبيق"} clearLabel={en ? "Clear" : "مسح"}
      onReset={() => router.push(route)}
      onSubmit={event => {
        const next = new URLSearchParams();
        for (const [field, value] of new FormData(event.currentTarget)) {
          if (String(value).trim()) next.set(field, String(value).trim());
        }
        router.push(route + "?" + next);
      }}>
      {Object.entries(labels).map(([field, text]) =>
        <FilterField key={field} id={field} label={text[lang]}>
          <input dir="ltr" id={field} name={field} defaultValue={query.get(field) ?? ""}
            placeholder={field === "start" || field === "end" ? "YYYY-MM-DD" : undefined} />
        </FilterField>)}
    </FilterBar>
    {!current ? <LoadingState label={en ? "Loading statement…" : "جارٍ تحميل الكشف…"} /> :
      !data ? <ErrorRetryState title={en ? "Statement unavailable" : "تعذر تحميل الكشف"}
        errorCode={String(current.status)} retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={() => { setState(undefined); bump(i => i + 1); }} /> :
      <>
        <section className={base.surfaceCard}>
          <h2>{en ? "Statement totals" : "إجماليات الكشف"}</h2>
          <LtrValue>{data.period.start} – {data.period.end}</LtrValue>
          {([
            ["gross_sales", "Gross sales", "إجمالي المبيعات"], ["discounts_total", "Discounts", "الخصومات"],
            ["fees_total", "Fees", "الرسوم"], ["net_commissions", "Commissions", "العمولات"],
            ["refunds", "Refunds", "المرتجعات"], ["adjustments", "Adjustments", "التعديلات"],
            ["held_amount", "Held", "المعلّق"], ["net_payable", "Net payable", "صافي المستحق"],
          ] as const).map(([field, english, arabic]) =>
            <p key={field}>{en ? english : arabic} <Money value={data.totals[field]} currency={data.currency} /></p>)}
          <a download href={data.links.csv} className={styles.utilityLink}>{en ? "Download CSV" : "تنزيل CSV"}</a>
        </section>
        {"order" in data && <section className={base.surfaceCard}>
          <Link className={styles.utilityLink} href={route + "?" + list}>{en ? "Back to statement" : "العودة إلى الكشف"}</Link>
          <h2><LtrValue>{data.order.reference}</LtrValue></h2>
          <Money value={data.order.total} currency={data.currency} /> {data.order.payment_status}
          {data.order_timeline.map((event, index) =>
            <p key={index}><LtrValue>{event.created_at}</LtrValue> {event.actor_role} · {event.to_status}</p>)}
          {data.payment_history.attempts.map((item, i) =>
            <p key={i}>{item.method} · {item.status} <Money value={item.amount} currency={item.currency}/></p>)}
        </section>}
        <DataTable caption={en ? "Entries" : "القيود"} rows={rows ?? []} getRowKey={r => r.id} wide
          emptyState={<h2>{en ? "No entries in this period" : "لا توجد قيود في هذه الفترة"}</h2>}
          columns={[
            { key: "order", header: labels.reference[lang], cell: r =>
              <Link className={styles.utilityLink} href={drill(r.order_id)}>{r.order_reference}</Link> },
            { key: "date", header: en ? "Posted" : "تاريخ القيد", cell: r => <LtrValue>{r.posted_at}</LtrValue> },
            { key: "kind", header: en ? "Type" : "النوع", cell: r => r.kind },
            { key: "net", header: en ? "Net payable" : "صافي المستحق", cell: r => <Money value={r.net_payable} currency={r.currency}/> },
          ]} />
        {data.unposted_held_orders.map(item => <p key={item.order_id}>
          <Link className={styles.utilityLink} href={drill(item.order_id)}>{item.order_reference}</Link>
          {" "}{item.hold_reason} <Money value={item.total} currency={item.currency}/>
        </p>)}
        {"page" in data && <nav className={styles.compactActions}>
          {[-1, 1].map(step => (step < 0 ? data.has_previous : data.has_next) &&
            <Link className={styles.utilityLink} key={step}
              href={route + "?" + new URLSearchParams({ ...Object.fromEntries(list), page: String(data.page + step) })}>
              {step < 0 ? (en ? "Previous" : "السابق") : (en ? "Next" : "التالي")}
            </Link>)}
        </nav>}
      </>}
  </div>;
}

export default function Statements() {
  return <Suspense><StatementPage /></Suspense>;
}

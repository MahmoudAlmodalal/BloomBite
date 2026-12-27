"use client";

import Link from "next/link";
import { paymentStatusLabel, type PaymentStatus } from "@/lib/live-orders";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import { historyLabel } from "@/components/dashboard/finance-labels";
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

function OrderDetails({ data, en }: { data: components["schemas"]["RestaurantStatementDetail"]; en: boolean }) {
  const { order, clearance, terms_snapshot: terms, payment_history: history } = data;
  const proof = history.delivery_proof;
  const label = (value: string) => historyLabel(value, en);
  const yesNo = (value: boolean) => value ? (en ? "Yes" : "نعم") : (en ? "No" : "لا");
  return <>
    <h2><LtrValue>{order.reference}</LtrValue></h2>
    <p>{en ? data.restaurant.name_en : data.restaurant.name_ar} · {label(order.order_status)}</p>
    <p><Money value={order.total} currency={order.currency} /> · {label(order.payment_method)} · {paymentStatusLabel(order.payment_status as PaymentStatus, en ? "en" : "ar")}</p>
    <h3>{en ? "Clearance" : "حالة التحقق"}</h3>
    <p>{en ? "Cash verified" : "التحقق من النقد"} · {yesNo(clearance.cash_verified)}</p>
    <p>{en ? "Provider verified" : "التحقق من المزوّد"} · {yesNo(clearance.provider_verified)}</p>
    <p>{en ? "Disputed" : "متنازع عليه"} · {yesNo(clearance.disputed)}</p>
    <p>{clearance.payout_eligible ? (en ? "Eligible for payout" : "مؤهل للصرف") :
      (en ? "Payout held" : "الصرف معلّق")} {label(clearance.hold_reason)}</p>
    {terms && <>
      <h3>{en ? "Frozen checkout terms" : "الشروط عند إتمام الطلب"}</h3>
      <LtrValue>{terms.captured_at}</LtrValue>
      <p>{en ? "Commission basis and rate" : "أساس ونسبة العمولة"} · {label(terms.commission_basis)}{" "}
        {terms.commission_rate_percent !== null && <LtrValue>{terms.commission_rate_percent}%</LtrValue>}</p>
      <p>{en ? "Discount funding" : "تمويل الخصم"} · {label(terms.discount_funding)}{" "}
        {terms.discount_platform_share_percent !== null && <>{en ? "Platform share" : "حصة المنصة"}{" "}
          <LtrValue>{terms.discount_platform_share_percent}%</LtrValue></>}</p>
      <p>{en ? "Fee allocation" : "توزيع الرسوم"} · {label(terms.fee_allocation)} ({label(terms.effective_delivery_owner)})</p>
      <p>{en ? "Restaurant net" : "صافي المطعم"} <Money value={terms.restaurant_net_amount} currency={terms.currency} fallback="—" /></p>
    </>}
    <h3>{en ? "Order timeline" : "سجل الطلب"}</h3>
    {data.order_timeline.map((event, i) =>
      <p key={i}><LtrValue>{event.created_at}</LtrValue> {label(event.actor_role)} · {label(event.event_type)} ·{" "}
        {event.from_status && <>{label(event.from_status)} {en ? "to" : "إلى"} </>}{label(event.to_status)}</p>)}
    <h3>{en ? "Payment history" : "سجل الدفع"}</h3>
    {proof && <p>{en ? "Delivery proof" : "إثبات التسليم"} <LtrValue>{proof.created_at}</LtrValue>{" "}
      {proof.cash_collected !== null && <>{en ? "Cash collected" : "النقد المحصّل"}{" "}
        <Money value={proof.cash_collected} currency={proof.currency} /></>}</p>}
    {history.attempts.map((item, i) =>
      <p key={i}><LtrValue>{item.created_at}</LtrValue> {label(item.method)} · {label(item.status)} / {label(item.provider_status)}{" "}
        <Money value={item.amount} currency={item.currency}/></p>)}
    {history.events.map((event, i) =>
      <p key={i}><LtrValue>{event.created_at}</LtrValue> {label(event.kind)} · {label(event.outcome)}{" "}
        {event.needs_review && (en ? "Needs review" : "بحاجة للمراجعة")}</p>)}
    {history.refunds.map((item, i) =>
      <p key={i}>{en ? "Refund" : "استرداد"} <LtrValue>{item.created_at}</LtrValue>{" "}
        <Money value={item.amount} currency={order.currency}/> · {label(item.status)} / {label(item.provider_status)}</p>)}
    {history.cash_reimbursements.map((item, i) =>
      <article key={i}><h4>{en ? "Cash reimbursement" : "تعويض نقدي"}</h4>
        <p><LtrValue>{item.created_at}</LtrValue> <Money value={item.amount} currency={order.currency}/> · {label(item.status)}</p>
        {item.events.map((event, j) => <p key={j}><LtrValue>{event.created_at}</LtrValue> {label(event.status)}</p>)}
      </article>)}
  </>;
}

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
            ["discount_restaurant", "Restaurant-funded discounts", "خصومات المطعم"],
            ["discount_platform", "Platform-funded discounts", "خصومات المنصة"],
            ["fee_restaurant", "Restaurant fees", "رسوم المطعم"], ["fee_platform", "Platform fees", "رسوم المنصة"],
            ["fee_driver", "Driver fees", "رسوم السائق"], ["net_total", "Posted net", "الصافي المرحّل"],
            ["unposted_held_total", "Unposted held", "المعلّق غير المرحّل"],
          ] as const).map(([field, english, arabic]) =>
            <p key={field}>{en ? english : arabic} <Money value={data.totals[field]} currency={data.currency} /></p>)}
          <div className={styles.compactActions}>
            <a download href={data.links.csv} className={styles.utilityLink}>{en ? "Download CSV" : "تنزيل CSV"}</a>
            <a download href={data.links.json} className={styles.utilityLink}>{en ? "Download JSON" : "تنزيل JSON"}</a>
          </div>
        </section>
        {"order" in data && <section className={base.surfaceCard}>
          <Link className={styles.utilityLink} href={route + "?" + list}>{en ? "Back to statement" : "العودة إلى الكشف"}</Link>
          <OrderDetails data={data} en={en} />
        </section>}
        <DataTable caption={en ? "Entries" : "القيود"} rows={rows ?? []} getRowKey={r => r.id} wide
          emptyState={<h2>{en ? "No entries in this period" : "لا توجد قيود في هذه الفترة"}</h2>}
          columns={[
            { key: "order", header: labels.reference[lang], cell: r =>
              <Link className={styles.utilityLink} href={drill(r.order_id)}><LtrValue>{r.order_reference}</LtrValue></Link> },
            { key: "date", header: en ? "Posted" : "تاريخ القيد", cell: r => <LtrValue>{r.posted_at}</LtrValue> },
            { key: "kind", header: en ? "Type" : "النوع", cell: r => historyLabel(r.kind, en) },
            { key: "reference", header: en ? "Entry reference" : "مرجع القيد", cell: r => <LtrValue>{r.entry_reference}</LtrValue> },
            { key: "gross", header: en ? "Gross sales" : "المبيعات", cell: r => <Money value={r.gross_sales} currency={r.currency}/> },
            { key: "commission", header: en ? "Commission" : "العمولة", cell: r => <Money value={r.commission} currency={r.currency}/> },
            { key: "refunds", header: en ? "Refunds" : "المرتجعات", cell: r => <Money value={r.refunds} currency={r.currency}/> },
            { key: "adjustments", header: en ? "Adjustments" : "التعديلات", cell: r => <Money value={r.adjustments} currency={r.currency}/> },
            { key: "restaurant", header: en ? "Restaurant net" : "صافي المطعم", cell: r => <Money value={r.restaurant_net} currency={r.currency}/> },
            { key: "held", header: en ? "Held" : "المعلّق", cell: r => <Money value={r.held_amount} currency={r.currency}/> },
            { key: "net", header: en ? "Net payable" : "صافي المستحق", cell: r => <Money value={r.net_payable} currency={r.currency}/> },
          ]} />
        {data.unposted_held_orders.map(item => <p key={item.order_id}>
          <Link className={styles.utilityLink} href={drill(item.order_id)}><LtrValue>{item.order_reference}</LtrValue></Link>
          {" "}{historyLabel(item.hold_reason, en)} <Money value={item.total} currency={item.currency}/>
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

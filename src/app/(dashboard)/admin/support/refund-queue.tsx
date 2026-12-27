"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { components } from "@/lib/api.generated";
import { paymentStatusLabel, type PaymentStatus } from "@/lib/live-orders";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { Command, dashboard, useQueue } from "@/components/dashboard/command";
import { AccessDeniedState, ErrorRetryState, LoadingState, Money, LtrValue } from "@/components/dashboard";
import styles from "@/components/dashboard/shell-views.module.css";
import base from "@/components/dashboard/dashboard.module.css";
import { Button } from "@/components/ui/button";

const statuses = {
  requested: ["Requested", "مطلوب"],
  pending: ["Pending", "قيد الانتظار"],
  failed: ["Failed", "تعذّر الاسترداد"],
  completed: ["Completed", "مكتمل"],
  rejected: ["Rejected", "مرفوض"],
};

const eventLabels: Record<string, string[]> = {
  ...statuses,
  approved: ["Approved", "تم الاعتماد"],
  retried: ["Retried", "أُعيدت المحاولة"],
  reconciled: ["Reconciled", "تمت المطابقة"],
};

const methods: Record<string, string[]> = {
  electronic: ["Electronic payment", "دفع إلكتروني"],
  cash_on_delivery: ["Cash on delivery", "الدفع عند الاستلام"],
  apple_pay: ["Apple Pay", "Apple Pay"],
};

const decisions = {
  approve: ["Approve refund", "اعتماد الاسترداد"], reject: ["Reject request", "رفض الطلب"],
  complete: ["Confirm cash paid", "تأكيد دفع النقد"], fail: ["Record failure", "تسجيل التعذر"],
  retry: ["Retry original claim", "إعادة المحاولة بنفس المطالبة"],
  reconcile: ["Reconcile", "مطابقة"],
};
type Decision = keyof typeof decisions;

function available(item: components["schemas"]["SupportRefundRecord"]): Decision[] {
  if (item.status === "requested") return ["approve", "reject"];
  if (item.status === "pending") return item.order_payment_method === "cash_on_delivery"
    ? ["complete", "fail"] : ["reconcile"];
  return item.status === "failed" ? ["retry", "reconcile"] : [];
}

export function RefundQueue({ finance }: { finance: boolean }) {
  const { en, session, activeGrant } = useAdminShell();
  const allowed = finance ? activeGrant.finance : activeGrant.support;
  const search = useSearchParams();
  const reference = search.get("reference") ?? "";
  const page = Number(search.get("page") || 1);
  const filters = new URLSearchParams();
  for (const field of ["reference", "order", "claim", "status"]) {
    const value = search.get(field);
    if (value) filters.set(field, value);
  }
  const encoded = filters.toString();
  const read = async (signal: AbortSignal) => {
    const header = { "X-Identity-ID": session.id };
    const [list, options] = await Promise.all([
      dashboard.GET("/staff/support/refunds", { params: { header, query: {
        ...Object.fromEntries(new URLSearchParams(encoded)), page,
      } }, signal }),
      finance ? null : dashboard.GET("/staff/support/refund-options", {
        params: { header, query: { reference: reference || undefined } }, signal,
      }),
    ]);
    if (!list.data || (options && !options.data)) throw new Error();
    return { ...list.data, cases: options?.data?.cases ?? [] };
  };
  const { data, failed, retry } = useQueue("requests:" + finance + ":" + encoded + ":" + page, allowed, read);
  if (!allowed) return <AccessDeniedState title={en ? "Access denied" : "رُفض الوصول"} code="403" />;
  return <div className={styles.stack}>
    <h1>{finance ? (en ? "Finance review" : "مراجعة المالية") : (en ? "Refund requests" : "طلبات الاسترداد")}</h1>
    <form className={base.filterFields} method="get">
      {Object.entries({ reference: ["Case reference", "مرجع التذكرة"], order: ["Order", "الطلب"],
        claim: ["Claim", "المطالبة"], status: ["Status", "الحالة"] }).map(([name, labels]) =>
        <label className={base.filterField} key={name}>{labels[en ? 0 : 1]}<input dir="ltr" name={name} defaultValue={filters.get(name) ?? ""}/></label>)}
      <Button type="submit">{en ? "Filter" : "تصفية"}</Button>
    </form>
    {failed ? <ErrorRetryState title={en ? "Unable to load requests" : "تعذر تحميل الطلبات"} onRetry={retry} /> :
      !data ? <LoadingState label={en ? "Loading…" : "جارٍ التحميل…"} /> : <>
        {!finance && data.cases.length > 0 &&
          <Command title={en ? "Request finance review" : "طلب مراجعة مالية"} send={(form, params) => {
            const selected = data.cases.find(c => c.reference === form.get("reference"))!;
            return dashboard.POST("/staff/support/refunds", { params, body: {
              grant_id: activeGrant.id, reference: selected.reference, order_reference: selected.order_reference,
              amount: String(form.get("amount")), rationale: String(form.get("rationale")),
              escalation_key: String(form.get("escalation_key") ?? "").trim() || undefined,
              submission_key: crypto.randomUUID(),
            } });
          }}>
            <label className={base.formControl}>{en ? "Case and remaining amount" : "التذكرة والمبلغ المتبقي"}
              <select name="reference" required defaultValue={reference}>
                <option value="">—</option>
                {data.cases.map(c => <option key={c.reference} value={c.reference} disabled={!c.eligible}>
                  {c.reference} · {c.order_reference} · {c.remaining} {c.currency}
                </option>)}
              </select>
            </label>
            <label className={base.formControl}>{en ? "Amount" : "المبلغ"}<input name="amount" required dir="ltr" inputMode="decimal" /></label>
            <label className={base.formControl}>{en ? "Reason" : "السبب"}<textarea name="rationale" required maxLength={500}/></label>
            <label className={base.formControl}>{en ? "Escalation key (optional)" : "مفتاح التصعيد (اختياري)"}
              <input name="escalation_key" dir="ltr" maxLength={128} />
            </label>
          </Command>}
        {!data.requests.length && <p>{en ? "No matching requests" : "لا توجد طلبات مطابقة"}</p>}
        {data.requests.map(item => <article key={item.id} className={base.surfaceCard}>
          <h2><LtrValue>{item.case_reference} · {item.order_reference}</LtrValue></h2>
          <div className={styles.compactActions}>
            <Money value={item.amount} currency={item.currency}/>
            <span>{statuses[item.status][en ? 0 : 1]}</span>
          </div>
          <p>{item.rationale}</p>
          <div className={styles.compactActions}>
            <span>{en ? "Order total" : "إجمالي الطلب"}</span>
            <Money value={item.order_total} currency={item.currency}/>
            <span>{en ? "Remaining refundable" : "المتبقي للاسترداد"}</span>
            <Money value={item.remaining_refundable} currency={item.currency}/>
          </div>
          <p>{methods[item.order_payment_method]?.[en ? 0 : 1] ?? item.order_payment_method} ·{" "}
            {paymentStatusLabel(item.order_payment_status as PaymentStatus, en ? "en" : "ar")}</p>
          <p>{en ? "Escalation key" : "مفتاح التصعيد"} · <LtrValue>{item.escalation_key}</LtrValue></p>
          <p><LtrValue>{item.claim} · {item.requested_by.email}</LtrValue></p>
          {finance && <Link href={"/admin/finance/history?order=" + item.order_id + "#payments"}
            className={styles.utilityLink}>{en ? "Payment log" : "سجل الدفع"}</Link>}
          {!finance && <Link href={"/admin/support/detail?reference=" + item.case_reference}
            className={styles.utilityLink}>{en ? "Open case" : "فتح التذكرة"}</Link>}
          {item.events.map(e => <p key={e.id}>
            <LtrValue>{e.created_at}</LtrValue> · {eventLabels[e.event_type]?.[en ? 0 : 1] ?? e.event_type} ·{" "}
            {e.actor_email ? <LtrValue>{e.actor_email}</LtrValue> : (en ? "System" : "النظام")} {e.evidence}
          </p>)}
          {finance && available(item).map(action =>
            <Command key={action} title={decisions[action][en ? 0 : 1]} send={(form, params) =>
              dashboard.POST("/staff/support/refunds/decision", { params, body: {
                action, revision: item.revision, grant_id: activeGrant.id, request_id: item.id,
                submission_key: crypto.randomUUID(), evidence: String(form.get("evidence") ?? ""),
              } })}>
              {action !== "reconcile" && <label className={base.formControl}>{en ? "Evidence" : "الإثبات"}
                <textarea name="evidence" required maxLength={500}/></label>}
            </Command>)}
        </article>)}
        <nav className={styles.compactActions}>
          {page > 1 && <Link href={"?" + encoded + "&page=" + (page - 1)}>{en ? "Previous" : "السابق"}</Link>}
          {data.has_next && <Link href={"?" + encoded + "&page=" + (page + 1)}>{en ? "Next" : "التالي"}</Link>}
        </nav>
      </>}
  </div>;
}

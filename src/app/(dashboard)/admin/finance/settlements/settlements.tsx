"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { Command, dashboard, useQueue } from "@/components/dashboard/command";
import { AccessDeniedState, ErrorRetryState, LoadingState, LtrValue, Money } from "@/components/dashboard";
import { Button } from "@/components/ui/button";
import base from "@/components/dashboard/dashboard.module.css";
import styles from "@/components/dashboard/shell-views.module.css";

const labels = {
  start: ["Start (UTC)", "البداية"], end: ["End (exclusive)", "النهاية غير المشمولة"],
  currency: ["Currency", "العملة"], beneficiary_type: ["Beneficiary type", "نوع المستفيد"],
  beneficiary_id: ["Beneficiary ID", "معرّف المستفيد"], status: ["Status", "الحالة"],
  batch_id: ["Batch ID", "معرّف الدفعة"],
};

const states = {
  pending_review: ["Pending review", "بانتظار المراجعة"],
  approved: ["Approved", "معتمدة"],
  returned: ["Returned", "مُعادة"],
  driver: ["Driver", "سائق"],
  restaurant: ["Restaurant", "مطعم"],
} as const;

export function Settlements({ payouts }: { payouts: boolean }) {
  const { en, session, activeGrant: grant } = useAdminShell();
  const search = useSearchParams();
  const query = new URLSearchParams();
  const fields = Object.entries(labels).filter(([k]) => !payouts || k === "batch_id");
  for (const [key] of fields) {
    const value = search.get(key);
    if (value) query.set(key, value);
  }
  const page = Number(search.get("page") || 1);
  const encoded = query.toString();
  const allowed = payouts ? grant.payout_record || grant.payout_reconcile :
    grant.settlement_prepare || grant.settlement_review;
  const load = async (signal: AbortSignal) => {
    const params = { header: { "X-Identity-ID": session.id }, query: {
      ...Object.fromEntries(new URLSearchParams(encoded)), page,
    } };
    const response = payouts ? await dashboard.GET("/staff/payouts", { params, signal }) :
      await dashboard.GET("/staff/batches", { params, signal });
    if (!response.data) throw new Error();
    return response.data;
  };
  const { data, retry, failed } = useQueue(`settlements:${payouts}:${encoded}:${page}`, allowed, load);
  if (!allowed) return <AccessDeniedState title={en ? "Access denied" : "رُفض الوصول"} code="403" />;
  const lang = en ? 0 : 1;
  const detail = data && "selected_batch" in data ? data.selected_batch : null;
  const decisions: ("approve" | "return" | "resubmit")[] = [];
  if (detail?.status === "returned" && grant.settlement_prepare) decisions.push("resubmit");
  if (detail?.status === "pending_review" && grant.settlement_review) decisions.push("approve", "return");
  return <div className={styles.stack}>
    <h1>{payouts ? (en ? "Payouts" : "المدفوعات") : (en ? "Settlement batches" : "دفعات التسوية")}</h1>
    <form method="get" className={base.filterFields}>
      {fields.map(([key, title]) => <label className={base.filterField} key={key}>{title[lang]}
        {key === "status" || key === "beneficiary_type" ?
          <select name={key} defaultValue={query.get(key) ?? ""}>
            <option value="">{en ? "All" : "الكل"}</option>
            {(key === "status" ? ["pending_review", "returned", "approved"] : ["driver", "restaurant"])
              .map(value => <option key={value} value={value}>{states[value as keyof typeof states][lang]}</option>)}
          </select> :
          <input name={key} dir="ltr" type={["start", "end"].includes(key) ? "date" : "text"}
            defaultValue={query.get(key) ?? ""} />}
      </label>)}
      <Button type="submit">{en ? "Filter" : "تصفية"}</Button>
    </form>
    {failed ? <ErrorRetryState title={en ? "Check the filters and retry" : "تحقق من عوامل التصفية"} onRetry={retry}/> :
      !data ? <LoadingState label={en ? "Loading…" : "جارٍ التحميل…"} /> :
      <>
        {"preview" in data && data.preview.map(group =>
          <article key={group.beneficiary_type + group.beneficiary_id + group.currency} className={base.surfaceCard}>
            <h2>{group.beneficiary_label}</h2>
            <p>{en ? "Eligible" : "المؤهل"} <Money value={group.eligible_total} currency={group.currency} /></p>
            <p>{en ? "Held" : "المعلّق"} <Money value={group.excluded.held_total} currency={group.currency} /></p>
            {grant.settlement_prepare && group.eligible_entries.length > 0 &&
              <Command title={en ? "Prepare batch" : "إعداد الدفعة"} send={(form, params) =>
                dashboard.POST("/staff/batches", { params, body: {
                  grant_id: grant.id, action: "prepare", currency: group.currency,
                  beneficiary_type: group.beneficiary_type, beneficiary_id: group.beneficiary_id,
                  start: data.filters.start, end: data.filters.end, notes: String(form.get("notes")),
                  entry_ids: form.getAll("entry").map(String),
                } })}>
                {group.eligible_entries.map(entry => <label key={entry.ledger_entry_id}>
                  <input type="checkbox" name="entry" defaultChecked value={entry.ledger_entry_id} />
                  <LtrValue>{entry.order_reference}</LtrValue> <Money value={entry.amount} currency={group.currency}/>
                </label>)}
                <label className={base.formControl}>{en ? "Notes" : "ملاحظات"}<textarea name="notes" maxLength={500}/></label>
              </Command>}
          </article>)}
        {detail && <section className={base.surfaceCard}>
          <h2>{detail.beneficiary_label} · <Money value={detail.total_amount} currency={detail.currency}/></h2>
          <p>{states[detail.status][lang]} {detail.notes} {detail.return_reason}</p>
          {detail.items?.map(entry => <p key={entry.ledger_entry_id}>
            <LtrValue>{entry.order_reference}</LtrValue> <Money value={entry.amount} currency={detail.currency}/>
          </p>)}
          {detail.decisions?.map((decision, index) => <p key={index}>{decision.action} · {decision.reason}</p>)}
          {decisions.map(action => <Command key={action}
            title={en ? action : { approve: "اعتماد", return: "إرجاع", resubmit: "إعادة الإرسال" }[action]}
            send={(form, params) => dashboard.POST("/staff/batches", { params, body: {
              grant_id: grant.id, action, batch_id: detail.id, revision: detail.revision,
              reason: String(form.get("reason")),
            } })}>
            <label className={base.formControl}>{en ? "Reason" : "السبب"}<textarea name="reason" required={action !== "approve"} maxLength={500}/></label>
          </Command>)}
        </section>}
        {!data.batches.length && <p>{en ? "No matching batches" : "لا توجد دفعات مطابقة"}</p>}
        {data.batches.map(row => "batch_id" in row ?
          <article key={row.batch_id} className={base.surfaceCard}>
            <h2>{row.beneficiary}</h2>
            <p><LtrValue>{row.batch_id} · {row.reference}</LtrValue></p>
            <p>{en ? "Outstanding" : "المتبقي"} <Money value={row.outstanding} currency={row.currency}/></p>
            <p>{en ? "Recorded" : "المسجل"} <Money value={row.recorded} currency={row.currency}/> · {row.evidence}</p>
            {row.checks.map(check => <p key={check.created_at}>
              <Money value={check.amount} currency={row.currency}/> · {check.actor} · {check.evidence}
            </p>)}
            {row.discrepancy && <p role="alert">{en ? "Amount mismatch" : "المبلغ غير متطابق"}</p>}
            {row.checked && <p>{en ? "Reconciled" : "تمت المطابقة"}</p>}
            {(!row.reference ? grant.payout_record : grant.payout_reconcile && !row.checked && row.recorded_by !== session.id) &&
              <Command title={row.reference ? (en ? "Reconcile payout" : "مطابقة الدفعة") : (en ? "Record payout" : "تسجيل الدفعة")}
                send={(values, params) => dashboard.POST("/staff/payouts", { params, body: {
                  grant_id: grant.id, action: row.reference ? "reconcile" : "record", batch_id: row.batch_id,
                  reference: row.reference || String(values.get("reference")), evidence: String(values.get("evidence")),
                  ...(row.reference ? { amount: String(values.get("amount")) } : {}),
                } })}>
                {row.reference ? <label className={base.formControl}>{en ? "Amount" : "المبلغ"}<input name="amount" dir="ltr" required inputMode="decimal"/></label> :
                  <label className={base.formControl}>{en ? "Bank reference" : "المرجع المصرفي"}<input name="reference" required dir="ltr"/></label>}
                <label className={base.formControl}>{en ? "Evidence" : "الإثبات"}<textarea required name="evidence" maxLength={500}/></label>
              </Command>}
          </article> :
          <Link key={row.id} className={styles.utilityLink} href={"?" + new URLSearchParams({
            ...Object.fromEntries(query), page: String(page), batch_id: row.id,
          })}>{row.beneficiary_label} · {states[row.status][lang]} · <Money value={row.total_amount} currency={row.currency}/></Link>)}
        <nav className={styles.compactActions}>
          {page > 1 && <Link href={"?" + encoded + "&page=" + (page - 1)}>{en ? "Previous" : "السابق"}</Link>}
          {data.has_next && <Link href={"?" + encoded + "&page=" + (page + 1)}>{en ? "Next" : "التالي"}</Link>}
        </nav>
      </>}
  </div>;
}

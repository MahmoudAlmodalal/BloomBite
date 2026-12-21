"use client";

import { useCallback, useState } from "react";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { Command, dashboard, useQueue } from "@/components/dashboard/command";
import { Button } from "@/components/ui/button";
import type { components } from "@/lib/api.generated";

const actions = {
  note: ["Internal note", "ملاحظة داخلية"], reply: ["Reply to customer", "رد للعميل"],
  assign: ["Assign", "إسناد"], reassign: ["Reassign", "إعادة إسناد"],
  investigate: ["Start investigation", "بدء التحقيق"], status: ["Update status", "تحديث الحالة"],
  escalate: ["Escalate", "تصعيد"], resolve: ["Resolve case", "حل التذكرة"],
};
type Action = components["schemas"]["SupportInvestigationAction"]["action"];

export function Investigation({ reference, revision }: { reference: string; revision: number }) {
  const { session, activeGrant, en } = useAdminShell();
  const [action, choose] = useState<Action>("note");
  const [page, setPage] = useState(1);
  const assign = action === "assign" || action === "reassign";
  const read = useCallback(async (signal: AbortSignal) => {
    const { data } = await dashboard.GET("/staff/support/agents", {
      params: { query: { page }, header: { "X-Identity-ID": session.id } }, signal,
    });
    if (!data) throw new Error();
    return data;
  }, [session.id, page]);
  const { data, failed, retry } = useQueue("agents:" + page, assign, read);
  const waiting = <>
    <option value="waiting_customer">{en ? "Waiting for customer" : "بانتظار العميل"}</option>
    <option value="waiting_support">{en ? "Waiting for support" : "بانتظار الدعم"}</option>
  </>;
  return <Command title={actions[action][en ? 0 : 1]} send={(form, params) =>
    dashboard.POST("/staff/support/cases/action", { params, body: {
      ...Object.fromEntries(form), action, reference, revision, grant_id: activeGrant.id,
      submission_key: crypto.randomUUID(),
    } })}>
    <label>{en ? "Case action" : "إجراء التذكرة"}
      <select value={action} onChange={event => choose(event.target.value as Action)}>
        {Object.entries(actions).map(([id, names]) => <option key={id} value={id}>{names[en ? 0 : 1]}</option>)}
      </select>
    </label>
    {assign && <>
      <label>{en ? "Assignee" : "المسؤول"}<select name="assignee_id" required={action === "reassign"}>
        <option value="">{action === "assign" ? (en ? "Myself" : "أنا") : "—"}</option>
        {data?.agents.map(agent => <option key={agent.id} value={agent.id}>{agent.label}</option>)}
      </select></label>
      {failed && <Button type="button" onClick={retry}>{en ? "Retry" : "إعادة المحاولة"}</Button>}
      {page > 1 && <Button type="button" onClick={() => setPage(page - 1)}>{en ? "Previous" : "السابق"}</Button>}
      {data?.has_next && <Button type="button" onClick={() => setPage(page + 1)}>{en ? "Next" : "التالي"}</Button>}
    </>}
    {action === "escalate" && <label>{en ? "Escalate to" : "التصعيد إلى"}
      <select name="escalated_to">
        <option value="senior_support">{en ? "Senior support" : "الدعم المتقدم"}</option>
        <option value="operations">{en ? "Operations" : "العمليات"}</option>
        <option value="finance">{en ? "Finance" : "المالية"}</option>
      </select></label>}
    {(assign || action === "escalate") && <label>{en ? "Reason" : "السبب"}
      <textarea name="reason" required={action === "escalate"} maxLength={500} /></label>}
    {(action === "note" || action === "reply") && <label key={action}>{actions[action][en ? 0 : 1]}
      <textarea required name="body" maxLength={2000} /></label>}
    {(action === "reply" || action === "status") && <label>{en ? "Next status" : "الحالة التالية"}
      <select name={action === "reply" ? "next_status" : "status"}>
        {waiting}
        {action === "reply" && <option value="investigating">{en ? "Investigating" : "قيد التحقيق"}</option>}
      </select></label>}
    {action === "resolve" && <>
      <label>{en ? "Outcome" : "النتيجة"}<select name="outcome">
        {["resolved_with_info", "customer_action_needed", "order_issue_confirmed", "no_fault_found",
          "duplicate", "referred_finance", "other"].map((value, index) =>
          <option key={value} value={value}>{en ? value.replaceAll("_", " ") :
            ["تقديم توضيح", "إجراء من العميل", "مشكلة مؤكدة", "لا يوجد خطأ", "مكررة", "إحالة للمالية", "أخرى"][index]}</option>)}
      </select></label>
      <label>{en ? "Resolution summary" : "ملخص الحل"}<textarea required name="summary" maxLength={1000}/></label>
    </>}
  </Command>;
}

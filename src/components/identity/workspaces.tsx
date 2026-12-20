"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, replaceSession, type Grant, type Session } from "./api";
import { resolveDashboardReturnTo } from "@/components/dashboard/paths";
import { useAction } from "./action";
import { Operator } from "./operator";
import { Finance } from "./finance";
import { Operations } from "./operations";
import { KitchenQueue } from "./kitchen-queue";
import { OwnerReviews } from "./owner-reviews";
import { DispatchQueue } from "./dispatch-queue";
import { MenuEditor } from "./menu-editor";
import { membershipLabels, RestaurantWorkspace } from "./restaurant";

const roles = {
  customer: ["Customer", "عميل"],
  restaurant: ["Restaurant", "مطعم"],
  driver: ["Driver", "سائق"],
  platform: ["Platform", "المنصة"],
};

export function Workspaces({ user, returnTo }: { user: Session; returnTo?: string }) {
  const en = user.language === "en";
  const { busy, run, feedback, reset } = useAction(en, true);
  const [factor, setFactor] = useState<number>();
  const [secret, setSecret] = useState("");
  const [members, setMembers] = useState<number>();
  const [publishedRevision, setPublishedRevision] = useState(0);
  const active = user.grants.find(g => g.id === user.grant_id);

  useEffect(() => {
    if (active?.role !== "restaurant" || active.member_role === "owner") return;
    let current = true;
    api<Grant & { member_count: number }>(`workspace?grant_id=${active.id}`, undefined, user.id).then(scope => {
      if (!current) return;
      if (scope.id !== active.id) window.location.reload();
      else setMembers(scope.member_count);
    }).catch(() => {
      if (current) replaceSession("/sign-in");
    });
    return () => { current = false; };
  }, [user.id, active]);

  function label(grant: Grant) {
    return [roles[grant.role][en ? 0 : 1], grant.restaurant_name].filter(Boolean).join(" · ");
  }

  async function select(id: number) {
    await api("workspace/select", { grant_id: id }, user.id);
    const selected = user.grants.find(g => g.id === id);
    const safeReturn = resolveDashboardReturnTo(returnTo ?? null);
    if (
      safeReturn &&
      selected &&
      ((selected.role === "platform" && (safeReturn === "/admin" || safeReturn.startsWith("/admin/") || safeReturn.startsWith("/admin?"))) ||
        ((selected.role === "restaurant" || selected.role === "driver") &&
          (safeReturn === "/workspace" || safeReturn.startsWith("/workspace/") || safeReturn.startsWith("/workspace?"))))
    ) {
      replaceSession(safeReturn);
      return;
    }
    replaceSession(window.location.pathname);
  }

  return <>
    <fieldset disabled={busy}>
      <h2>{active ? label(active) : (en ? "Choose a workspace" : "اختر مساحة العمل")}</h2>
      {active?.member_role && <strong>{membershipLabels[active.member_role][en ? 0 : 1]}</strong>}
      {members !== undefined && active?.member_role !== "owner" && <p>{en ? "Members" : "الأعضاء"} · {members}</p>}
      {(user.grants.length > 1 || !active) && user.grants.map(grant =>
        <button type="button" key={grant.id} aria-pressed={grant.id === active?.id} onClick={() => {
          reset();
          if (grant.role === "platform" && !user.mfa_verified) setFactor(grant.id);
          else void run(() => select(grant.id));
        }}>{label(grant)}</button>)}
      {factor && <form method="post" onSubmit={event => {
        event.preventDefault();
        const code = new FormData(event.currentTarget).get("code");
        void run(async () => {
          await api("auth/mfa/verify", { code }, user.id);
          setSecret("");
          await select(factor);
        });
      }}>
        {secret ? <p>{en ? "Add this key to your authenticator app" : "أضف هذا المفتاح إلى تطبيق المصادقة"} <code dir="ltr">{secret}</code></p> :
          <button type="button" onClick={() => run(async () => {
            const result = await api<{secret: string}>("auth/mfa/enroll", {}, user.id);
            setSecret(result.secret);
          })}>{en ? "Set up authenticator" : "إعداد تطبيق المصادقة"}</button>}
        <label>{en ? "Authenticator code" : "رمز المصادقة"}<input name="code" autoComplete="one-time-code" inputMode="numeric" required /></label>
        <button type="submit">{en ? "Verify and enter" : "تحقق وادخل"}</button>
        <button type="button" onClick={() => { setSecret(""); setFactor(undefined); reset(); }}>{en ? "Cancel" : "إلغاء"}</button>
      </form>}
      {feedback}
      <details>
        <summary>{en ? "Accept invitation" : "قبول الدعوة"}</summary>
        <form method="post" onSubmit={event => {
          event.preventDefault();
          const token = new FormData(event.currentTarget).get("token");
          void run(async () => {
            const result = await api<{ reauthenticate?: boolean }>("auth/invite/accept", { token }, user.id);
            replaceSession(result.reauthenticate ? (en ? "/en/sign-in" : "/sign-in") : window.location.pathname);
          });
        }}>
          <label>{en ? "Invitation code" : "رمز الدعوة"}<input name="token" type="password" autoComplete="off" required /></label>
          <button type="submit">{en ? "Join workspace" : "الانضمام لمساحة العمل"}</button>
        </form>
      </details>
    </fieldset>
    {(active?.role === "restaurant" || active?.role === "driver") && (
      <Link href="/workspace">{en ? "Workspace overview" : "مساحة العمل"}</Link>
    )}
    {active && <Finance key={active.id} grant={active} user={user} />}
    {active?.role === "restaurant" && (active.member_role === "owner" || active.member_role === "manager") &&
      <>
        <DispatchQueue key={`dispatch-${active.id}`} user={user} grant={active} />
        {active.member_role === "owner" && <OwnerReviews key={`reviews-${active.id}`} user={user} grant={active} />}
        <MenuEditor key={`menu-${active.id}`} user={user} grant={active} onPublished={setPublishedRevision} />
        <RestaurantWorkspace key={active.id} user={user} grant={active} />
      </>}
    {active?.role === "restaurant" && <>
      <KitchenQueue key={`kitchen-${active.id}`} user={user} grant={active} />
      <Operations key={active.id} user={user} grant={active} publishedRevision={publishedRevision} />
    </>}
    {active?.role === "platform" && user.mfa_verified && <>
      <Link href="/admin">{en ? "Admin overview" : "لوحة الإدارة"}</Link>
      {(active.can_manage || active.operations || active.support || active.finance) &&
        <a href={active.can_manage || active.operations ? "/api/v1/staff/console"
          : active.support ? "/api/v1/staff/console/support" : "/api/v1/staff/console/cash-reimbursements"}>
          {en ? "Staff console" : "لوحة الموظفين"}
        </a>}
      {[
        { allowed: active.support, path: "cases", label: en ? "Support cases" : "طلبات الدعم" },
        { allowed: active.support, path: "review-reports", label: en ? "Review reports" : "بلاغات التقييمات" },
        { allowed: active.support, path: "support-refunds", label: en ? "Request a refund" : "طلب استرداد" },
        { allowed: active.finance, path: "finance-refunds", label: en ? "Review refund requests" : "مراجعة طلبات الاسترداد" },
      ].map(({ allowed, path, label }) =>
        allowed && <a key={path} href={`/api/v1/staff/console/${path}`}>{label}</a>
      )}
      {active.can_manage && <Operator user={user} />}
    </>}
  </>;
}

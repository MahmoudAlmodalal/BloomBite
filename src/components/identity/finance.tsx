"use client";

import { useEffect, useState } from "react";
import { api, type Grant, type Session } from "./api";

type Balance = {
  delivery_earnings: string | null;
  cash_owed: string;
  disputed_amount: string;
};
type Shift = Balance & {
  currency: string;
  earnings_pending_count: number;
  trips: (Balance & { order_reference: string })[];
};
type Props = { grant: Grant; user: Session };

function DriverBalance({ grant, user }: Props) {
  const en = user.language === "en";
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [shifts, setShifts] = useState<Shift[] | null>();
  useEffect(() => {
    let current = true;
    api<{ shifts: Shift[] }>(`delivery/balance?grant_id=${grant.id}&start=${day}`, undefined, user.id)
      .then(data => { if (current) setShifts(data.shifts); })
      .catch(() => { if (current) setShifts(null); });
    return () => { current = false; };
  }, [grant.id, user.id, day]);

  return <fieldset>
    <legend>{en ? "Shift balance" : "رصيد الوردية"}</legend>
    <label>{en ? "Delivery date (UTC)" : "تاريخ التسليم (UTC)"}
      <input type="date" value={day} onChange={event => {
        const date = event.target.value;
        if (date && date !== day) { setShifts(undefined); setDay(date); }
      }} />
    </label>
    {shifts === undefined ? <p role="status">{en ? "Loading…" : "جار التحميل…"}</p>
      : shifts === null ? <p role="alert">{en ? "Balance unavailable" : "الرصيد غير متاح"}</p>
      : !shifts.length ? <p>{en ? "No deliveries on this date" : "لا توجد توصيلات في هذا التاريخ"}</p>
      : shifts.map(shift => <div key={shift.currency} style={{ overflowX: "auto" }}>
        <table>
          <caption>{shift.currency}</caption>
          <thead><tr>
            <th>{en ? "Order" : "الطلب"}</th><th>{en ? "Earnings" : "الأرباح"}</th>
            <th>{en ? "Cash owed" : "النقد المستحق"}</th><th>{en ? "Disputed" : "متنازع عليه"}</th>
          </tr></thead>
          <tbody>{shift.trips.map(trip => <tr key={trip.order_reference}>
            <th scope="row" dir="ltr">{trip.order_reference}</th>
            <td>{trip.delivery_earnings ?? (en ? "Pending" : "معلق")}</td>
            <td>{trip.cash_owed}</td><td>{trip.disputed_amount}</td>
          </tr>)}</tbody>
          <tfoot><tr><th>{en ? "Total" : "المجموع"}</th>
            <td>{shift.delivery_earnings}</td><td>{shift.cash_owed}</td><td>{shift.disputed_amount}</td>
          </tr></tfoot>
        </table>
        {shift.earnings_pending_count > 0 && <p>{en ? "Trips awaiting earnings" : "رحلات بانتظار الأرباح"} · {shift.earnings_pending_count}</p>}
      </div>)}
  </fieldset>;
}

export function Finance({ grant, user }: Props) {
  const en = user.language === "en";
  if (grant.role === "driver") return <DriverBalance grant={grant} user={user} />;
  if (grant.role === "restaurant" && (grant.member_role === "owner" || grant.member_role === "manager")) {
    return <a href={`/api/v1/workspace/statements?grant_id=${grant.id}&format=html`}>{en ? "Restaurant statements" : "كشوف حساب المطعم"}</a>;
  }
  if (grant.role !== "platform" || !user.mfa_verified) return null;
  const pages = [
    [grant.finance, "ledger", "Ledger", "دفتر الحسابات"],
    [grant.cashier, "handovers", "Cash handovers", "تسليم النقد"],
    [grant.provider_reconcile, "provider", "Provider reconciliation", "مطابقة مزود الدفع"],
    [grant.can_manage, "performance", "Financial performance", "الأداء المالي"],
    [grant.settlement_prepare || grant.settlement_review, "batches", "Settlement batches", "دفعات التسوية"],
    [grant.payout_record || grant.payout_reconcile, "payouts", "Payouts", "الدفعات"],
  ] as const;
  return <>{pages.map(([allowed, path, english, arabic]) => allowed &&
    <a key={path} href={`/api/v1/staff/console/${path}`}>{en ? english : arabic}</a>)}</>;
}

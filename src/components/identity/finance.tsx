"use client";

import { useEffect, useState } from "react";
import {
  DataTable,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
  type DataTableColumn,
} from "@/components/dashboard";
import { api, type Grant, type Session } from "./api";

type Balance = {
  delivery_earnings: string | null;
  cash_owed: string;
  disputed_amount: string;
};
type ShiftTrip = Balance & { order_reference: string };
type Shift = Balance & {
  currency: string;
  earnings_pending_count: number;
  trips: ShiftTrip[];
};
type Props = { grant: Grant; user: Session };

function DriverBalance({ grant, user }: Props) {
  const en = user.language === "en";
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [shifts, setShifts] = useState<Shift[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api<{ shifts: Shift[] }>(`delivery/balance?grant_id=${grant.id}&start=${day}`, undefined, user.id)
      .then(data => { if (current) setShifts(data.shifts); })
      .catch(() => { if (current) setShifts(null); });
    return () => { current = false; };
  }, [grant.id, user.id, day, attempt]);

  return <fieldset>
    <legend>{en ? "Shift balance" : "رصيد الوردية"}</legend>
    <label>{en ? "Delivery date (UTC)" : "تاريخ التسليم (UTC)"}
      <input type="date" value={day} onChange={event => {
        const date = event.target.value;
        if (date && date !== day) { setShifts(undefined); setDay(date); }
      }} />
    </label>
    {shifts === undefined ? (
      <LoadingState label={en ? "Loading…" : "جار التحميل…"} rows={2} />
    ) : shifts === null ? (
      <ErrorRetryState
        title={en ? "Balance unavailable" : "الرصيد غير متاح"}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={() => {
          setShifts(undefined);
          setAttempt(value => value + 1);
        }}
      />
    ) : !shifts.length ? (
      <EmptyState
        title={en ? "No deliveries on this date" : "لا توجد توصيلات في هذا التاريخ"}
        icon="Paper"
      />
    ) : shifts.map(shift => {
      const columns: DataTableColumn<ShiftTrip>[] = [
        {
          key: "order",
          header: en ? "Order" : "الطلب",
          rowHeader: true,
          dir: "ltr",
          cell: trip => <LtrValue mono>{trip.order_reference}</LtrValue>,
          footer: en ? "Total" : "المجموع",
        },
        {
          key: "earnings",
          header: en ? "Earnings" : "الأرباح",
          align: "end",
          cell: trip => trip.delivery_earnings === null
            ? <StatusBadge tone="warning">{en ? "Pending" : "معلق"}</StatusBadge>
            : <Money value={trip.delivery_earnings} />,
          footer: <Money value={shift.delivery_earnings} />,
        },
        {
          key: "cash_owed",
          header: en ? "Cash owed" : "النقد المستحق",
          align: "end",
          cell: trip => <Money value={trip.cash_owed} />,
          footer: <Money value={shift.cash_owed} />,
        },
        {
          key: "disputed",
          header: en ? "Disputed" : "متنازع عليه",
          align: "end",
          cell: trip => <Money value={trip.disputed_amount} />,
          footer: <Money value={shift.disputed_amount} />,
        },
      ];
      return (
        <section key={shift.currency}>
          <DataTable
            caption={shift.currency}
            columns={columns}
            rows={shift.trips}
            getRowKey={trip => trip.order_reference}
            showFooter
            wide
            scrollHint={en ? "Scroll horizontally to see all columns" : "مرّر أفقيًا لعرض جميع الأعمدة"}
          />
          {shift.earnings_pending_count > 0 && (
            <NoticeBanner tone="info">
              {en ? "Trips awaiting earnings" : "رحلات بانتظار الأرباح"} · {shift.earnings_pending_count}
            </NoticeBanner>
          )}
        </section>
      );
    })}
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

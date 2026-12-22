"use client";

import createClient from "openapi-fetch";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import {
  AccessDeniedState,
  DataTable,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FilterBar,
  FilterField,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
  type DataTableColumn,
} from "@/components/dashboard";
import { RequestError, type Grant, type Session } from "./api";

type CurrencyTotal = components["schemas"]["DriverBalanceTotals"];
type ShiftTrip = components["schemas"]["DriverBalanceTrip"];
type Shift = components["schemas"]["DriverBalanceShift"];
type BalancePayload = components["schemas"]["DriverBalanceResponse"];
type BalanceQuery = paths["/delivery/balance"]["get"]["parameters"]["query"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

type LoadState =
  | { kind: "ready"; data: BalancePayload }
  | { kind: "denied"; code: string }
  | { kind: "error"; code?: string };

export type DriverBalanceFilters = {
  start: string;
  end: string;
  currency: string;
};

export type DriverBalanceProps = {
  grant: Grant;
  user: Session;
  variant?: "account" | "workspace";
  start?: string;
  end?: string;
  currency?: string;
  invalidFilterMessage?: string | null;
  onApplyFilters?: (next: DriverBalanceFilters) => void;
  onResetFilters?: () => void;
  onUnauthorized?: () => void;
  accountHref?: string;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const MAX_WINDOW_DAYS = 366;

export function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseUtcDateMs(raw: string): number | null {
  if (!DATE_PATTERN.test(raw)) return null;
  const [year, month, day] = raw.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === raw ? ms : null;
}

export function validateBalanceFilters(
  filters: DriverBalanceFilters,
  en: boolean,
): string | null {
  const startRaw = filters.start.trim();
  const endRaw = filters.end.trim();
  const currencyRaw = filters.currency.trim();

  const startMs = startRaw ? parseUtcDateMs(startRaw) : null;
  const endMs = endRaw ? parseUtcDateMs(endRaw) : null;

  if (startRaw && (startMs === null || startRaw === "9999-12-31")) {
    return en
      ? "Enter a valid start date in YYYY-MM-DD (UTC) format."
      : "أدخل تاريخ بداية صالحًا بصيغة YYYY-MM-DD (UTC).";
  }
  if (endRaw && (endMs === null || endRaw === "0001-01-01")) {
    return en
      ? "Enter a valid exclusive end date in YYYY-MM-DD (UTC) format."
      : "أدخل تاريخ نهاية حصري صالحًا بصيغة YYYY-MM-DD (UTC).";
  }
  if (startMs !== null && endMs !== null) {
    const diffDays = (endMs - startMs) / 86_400_000;
    if (diffDays <= 0 || diffDays > MAX_WINDOW_DAYS) {
      return en
        ? `End date must be after start date and within ${MAX_WINDOW_DAYS} days (UTC).`
        : `يجب أن يكون تاريخ النهاية بعد تاريخ البداية وخلال ${MAX_WINDOW_DAYS} يومًا (UTC).`;
    }
  }
  if (currencyRaw && !CURRENCY_PATTERN.test(currencyRaw)) {
    return en
      ? "Currency must be a 3-letter uppercase code (for example ILS or USD)."
      : "يجب أن تكون العملة رمزًا من 3 أحرف كبيرة (مثل ILS أو USD).";
  }
  return null;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function buildBalanceQueryKey(grantId: number, start: string, end: string, currency: string): string {
  const params = new URLSearchParams();
  params.set("grant_id", String(grantId));
  if (start) params.set("start", start);
  if (end) params.set("end", end);
  if (currency) params.set("currency", currency);
  return params.toString();
}

function buildBalanceQuery(grantId: number, start: string, end: string, currency: string): BalanceQuery {
  const query: BalanceQuery = { grant_id: grantId };
  if (start) query.start = start;
  if (end) query.end = end;
  if (currency) query.currency = currency;
  return query;
}

async function fetchDriverBalance(
  query: BalanceQuery,
  userId: number,
  signal: AbortSignal,
): Promise<BalancePayload> {
  let result;
  try {
    result = await client.GET("/delivery/balance", {
      params: {
        query,
        header: { "X-Identity-ID": userId },
      },
      signal,
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new RequestError(502, "invalid_response");
    }
    throw error;
  }
  const { data, error, response } = result;
  if (!response.ok) {
    const body = error && typeof error === "object" ? error : undefined;
    const code = body && typeof body.error === "string" ? body.error : "failed";
    throw new RequestError(response.status, code, body);
  }
  if (!data || !("shifts" in data) || !Array.isArray(data.shifts)) {
    throw new RequestError(502, "invalid_response");
  }
  return data;
}

function ShiftTables({ shifts, en }: { shifts: Shift[]; en: boolean }) {
  return (
    <>
      {shifts.map(shift => {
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
        const caption = shift.shift_date
          ? `${shift.currency} · ${shift.shift_date}`
          : shift.currency;
        const rowKey = `${shift.shift_date ?? "shift"}:${shift.currency}`;
        return (
          <section
            key={rowKey}
            style={{ display: "grid", gap: "var(--spacing-bb-12)", minInlineSize: 0 }}
          >
            <DataTable
              caption={caption}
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
    </>
  );
}

function CurrencyTotals({
  totals,
  en,
}: {
  totals: Record<string, CurrencyTotal>;
  en: boolean;
}) {
  const currencies = Object.keys(totals).sort();
  if (currencies.length === 0) return null;

  return (
    <>
      {currencies.map(currency => {
        const summary = totals[currency];
        return (
          <DetailGrid
            key={currency}
            title={en ? `Totals · ${currency}` : `الإجماليات · ${currency}`}
            columns={3}
            items={[
              {
                key: "trips",
                label: en ? "Trips" : "الرحلات",
                value: <LtrValue mono>{String(summary.trips_count)}</LtrValue>,
              },
              {
                key: "earnings",
                label: en ? "Earnings" : "الأرباح",
                value: <Money value={summary.delivery_earnings} currency={currency} size="md" />,
              },
              {
                key: "cash_owed",
                label: en ? "Cash owed" : "النقد المستحق",
                value: <Money value={summary.cash_owed} currency={currency} size="md" />,
              },
              {
                key: "pending",
                label: en ? "Pending earnings" : "أرباح معلقة",
                value: <LtrValue mono>{String(summary.earnings_pending_count)}</LtrValue>,
              },
              {
                key: "shortage",
                label: en ? "Shortage" : "العجز",
                value: <Money value={summary.shortage} currency={currency} />,
              },
              {
                key: "disputed",
                label: en ? "Disputed" : "متنازع عليه",
                value: <Money value={summary.disputed_amount} currency={currency} />,
              },
            ]}
          />
        );
      })}
    </>
  );
}

export function DriverBalance({
  grant,
  user,
  variant = "account",
  start: controlledStart,
  end: controlledEnd = "",
  currency: controlledCurrency = "",
  invalidFilterMessage = null,
  onApplyFilters,
  onResetFilters,
  onUnauthorized,
  accountHref,
}: DriverBalanceProps) {
  const en = user.language === "en";
  const isWorkspace = variant === "workspace";
  const startId = useId();
  const endId = useId();
  const currencyId = useId();

  const [localDay, setLocalDay] = useState(todayUtcIso);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; state: LoadState } | null>(null);

  const activeStart = isWorkspace ? (controlledStart ?? todayUtcIso()) : localDay;
  const activeEnd = isWorkspace ? controlledEnd : "";
  const activeCurrency = isWorkspace ? controlledCurrency : "";

  const draftSyncKey = `${grant.id}:${activeStart}:${activeEnd}:${activeCurrency}`;
  const [draftState, setDraftState] = useState<{
    syncKey: string;
    start: string;
    end: string;
    currency: string;
    error: string | null;
  }>(() => ({
    syncKey: draftSyncKey,
    start: activeStart,
    end: activeEnd,
    currency: activeCurrency,
    error: null,
  }));
  const draft = draftState.syncKey === draftSyncKey
    ? draftState
    : {
        syncKey: draftSyncKey,
        start: activeStart,
        end: activeEnd,
        currency: activeCurrency,
        error: null,
      };

  const queryKey = buildBalanceQueryKey(grant.id, activeStart, activeEnd, activeCurrency);
  const requestKey = `${user.id}:${grant.id}:${queryKey}:${attempt}`;
  const blockedByInvalidFilter = isWorkspace && Boolean(invalidFilterMessage);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    if (blockedByInvalidFilter) return;
    const controller = new AbortController();
    const query = buildBalanceQuery(grant.id, activeStart, activeEnd, activeCurrency);
    fetchDriverBalance(query, user.id, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.grant_id !== undefined && data.grant_id !== grant.id) {
          setLoaded({ key: requestKey, state: { kind: "denied", code: "403" } });
          return;
        }
        setLoaded({ key: requestKey, state: { kind: "ready", data } });
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (error instanceof RequestError) {
          if (error.status === 401) {
            onUnauthorizedRef.current?.();
            setLoaded({ key: requestKey, state: { kind: "error", code: "401" } });
            return;
          }
          if (error.status === 403) {
            setLoaded({
              key: requestKey,
              state: { kind: "denied", code: error.message || "403" },
            });
            return;
          }
          setLoaded({
            key: requestKey,
            state: { kind: "error", code: String(error.status) },
          });
          return;
        }
        setLoaded({ key: requestKey, state: { kind: "error" } });
      });
    return () => {
      controller.abort();
    };
  }, [activeCurrency, activeEnd, activeStart, blockedByInvalidFilter, grant.id, requestKey, user.id]);

  const current = loaded?.key === requestKey ? loaded.state : null;

  function handleWorkspaceSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextFilters = {
      start: draft.start.trim(),
      end: draft.end.trim(),
      currency: draft.currency.trim(),
    };
    const validationError = validateBalanceFilters(nextFilters, en);
    if (validationError) {
      setDraftState({ ...draft, syncKey: draftSyncKey, error: validationError });
      return;
    }
    setDraftState({ ...nextFilters, syncKey: draftSyncKey, error: null });
    onApplyFilters?.(nextFilters);
  }

  function handleWorkspaceReset() {
    setDraftState({
      syncKey: draftSyncKey,
      start: todayUtcIso(),
      end: "",
      currency: "",
      error: null,
    });
    onResetFilters?.();
  }

  const content = blockedByInvalidFilter ? (
    <ErrorRetryState
      title={en ? "Invalid balance filter" : "معاملات التصفية غير صالحة"}
      description={invalidFilterMessage ?? undefined}
      errorCode="400"
      retryLabel={en ? "Reset filters" : "إعادة ضبط الفلاتر"}
      onRetry={handleWorkspaceReset}
    />
  ) : current === null ? (
    <LoadingState label={en ? "Loading…" : "جار التحميل…"} rows={2} />
  ) : current.kind === "denied" ? (
    <AccessDeniedState
      title={
        current.code === "driver_not_approved"
          ? en ? "Driver profile not approved" : "ملف السائق غير معتمد"
          : en ? "Balance access denied" : "تم رفض الوصول إلى الرصيد"
      }
      description={
        en
          ? "Only your active, approved driver workspace can retrieve shift balances."
          : "يمكن لمساحة عمل السائق النشطة والمعتمدة فقط عرض أرصدة الورديات."
      }
      code={current.code}
      action={
        accountHref ? (
          <a href={accountHref}>{en ? "Go to account" : "الذهاب إلى حسابي"}</a>
        ) : undefined
      }
    />
  ) : current.kind === "error" ? (
    <ErrorRetryState
      title={en ? "Balance unavailable" : "الرصيد غير متاح"}
      errorCode={current.code}
      retryLabel={en ? "Retry" : "إعادة المحاولة"}
      onRetry={() => {
        setLoaded(null);
        setAttempt(value => value + 1);
      }}
    />
  ) : !current.data.shifts.length ? (
    <EmptyState
      title={en ? "No deliveries on this date" : "لا توجد توصيلات في هذا التاريخ"}
      icon="Paper"
    />
  ) : (
    <>
      {isWorkspace && current.data.totals_by_currency && (
        <CurrencyTotals totals={current.data.totals_by_currency} en={en} />
      )}
      <ShiftTables shifts={current.data.shifts} en={en} />
    </>
  );

  if (!isWorkspace) {
    return (
      <fieldset>
        <legend>{en ? "Shift balance" : "رصيد الوردية"}</legend>
        <label>
          {en ? "Delivery date (UTC)" : "تاريخ التسليم (UTC)"}
          <input
            type="date"
            value={localDay}
            onChange={event => {
              const date = event.target.value;
              if (date && date !== localDay) {
                setLoaded(null);
                setLocalDay(date);
              }
            }}
          />
        </label>
        {content}
      </fieldset>
    );
  }

  const filterError = draft.error;

  return (
    <div style={{ display: "grid", gap: "var(--spacing-bb-16)", minInlineSize: 0 }}>
      <FilterBar
        ariaLabel={en ? "Filter shift balance" : "تصفية رصيد الورديات"}
        applyLabel={en ? "Apply" : "تطبيق"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={current === null && !blockedByInvalidFilter}
        onSubmit={handleWorkspaceSubmit}
        onReset={handleWorkspaceReset}
        summary={
          <span dir="ltr">
            {en ? "UTC window" : "النطاق الزمني (UTC)"}: {activeStart}
            {activeEnd ? ` → ${activeEnd}` : ""}
            {activeCurrency ? ` · ${activeCurrency}` : ""}
          </span>
        }
      >
        <FilterField id={startId} label={en ? "Start date (UTC)" : "تاريخ البداية (UTC)"}>
          <input
            id={startId}
            type="date"
            value={draft.start}
            onChange={event =>
              setDraftState({ ...draft, syncKey: draftSyncKey, start: event.target.value, error: null })
            }
          />
        </FilterField>
        <FilterField
          id={endId}
          label={en ? "End date (UTC, exclusive)" : "تاريخ النهاية (UTC، حصري)"}
        >
          <input
            id={endId}
            type="date"
            value={draft.end}
            onChange={event =>
              setDraftState({ ...draft, syncKey: draftSyncKey, end: event.target.value, error: null })
            }
          />
        </FilterField>
        <FilterField id={currencyId} label={en ? "Currency" : "العملة"}>
          <input
            id={currencyId}
            type="text"
            dir="ltr"
            inputMode="text"
            autoComplete="off"
            maxLength={3}
            placeholder={en ? "All (e.g. ILS, USD)" : "الكل (مثل ILS، USD)"}
            value={draft.currency}
            onChange={event =>
              setDraftState({
                ...draft,
                syncKey: draftSyncKey,
                currency: event.target.value,
                error: null,
              })
            }
          />
        </FilterField>
      </FilterBar>

      {filterError && <NoticeBanner tone="error">{filterError}</NoticeBanner>}
      {content}
    </div>
  );
}

export function Finance({ grant, user }: { grant: Grant; user: Session }) {
  const en = user.language === "en";
  if (grant.role === "driver") return <DriverBalance grant={grant} user={user} />;
  if (grant.role === "restaurant" && (grant.member_role === "owner" || grant.member_role === "manager")) {
    return <a href="/workspace/statements">{en ? "Restaurant statements" : "كشوف حساب المطعم"}</a>;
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

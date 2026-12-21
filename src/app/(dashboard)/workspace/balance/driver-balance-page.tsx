"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import {
  AccessDeniedState,
  useWorkspaceShell,
} from "@/components/dashboard";
import { clearDevice } from "@/components/identity/api";
import {
  DriverBalance,
  todayUtcIso,
  validateBalanceFilters,
  type DriverBalanceFilters,
} from "@/components/identity/finance";

const ALLOWED_KEYS = new Set(["start", "end", "currency"]);

function buildBalanceHref(filters: DriverBalanceFilters): string {
  const params = new URLSearchParams();
  if (filters.start) params.set("start", filters.start);
  if (filters.end) params.set("end", filters.end);
  if (filters.currency) params.set("currency", filters.currency);
  const qs = params.toString();
  return qs ? `/workspace/balance?${qs}` : "/workspace/balance";
}

function parseBalanceSearchParams(
  searchParams: ReturnType<typeof useSearchParams>,
  en: boolean,
): {
  filters: DriverBalanceFilters;
  invalidMessage: string | null;
  hasDisallowedParams: boolean;
} {
  let hasDisallowedParams = false;
  for (const key of searchParams.keys()) {
    if (!ALLOWED_KEYS.has(key) || searchParams.getAll(key).length > 1) {
      hasDisallowedParams = true;
    }
  }

  const startValues = searchParams.getAll("start");
  const endValues = searchParams.getAll("end");
  const currencyValues = searchParams.getAll("currency");

  if (startValues.length > 1 || endValues.length > 1 || currencyValues.length > 1) {
    return {
      filters: { start: todayUtcIso(), end: "", currency: "" },
      invalidMessage: en
        ? "Duplicate balance filter parameters were provided."
        : "تم تمرير معاملات تصفية مكررة للرصيد.",
      hasDisallowedParams: true,
    };
  }

  const rawStart = (startValues[0] ?? "").trim();
  const rawEnd = (endValues[0] ?? "").trim();
  const rawCurrency = (currencyValues[0] ?? "").trim();

  const filters: DriverBalanceFilters = {
    start: rawStart || todayUtcIso(),
    end: rawEnd,
    currency: rawCurrency,
  };

  return {
    filters,
    invalidMessage: validateBalanceFilters(filters, en),
    hasDisallowedParams,
  };
}

export function DriverBalancePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, activeGrant, scope, en, accountHref } = useWorkspaceShell();

  const parsed = useMemo(
    () => parseBalanceSearchParams(searchParams, en),
    [searchParams, en],
  );

  // Drop unknown, duplicate, or sensitive query parameters (e.g. grant_id, driver_id, email, token)
  // without issuing a second balance fetch.
  useEffect(() => {
    if (!parsed.hasDisallowedParams) return;
    const cleanParams = new URLSearchParams();
    for (const key of ALLOWED_KEYS) {
      const values = searchParams.getAll(key);
      if (values.length === 1 && values[0].trim()) {
        cleanParams.set(key, values[0].trim());
      }
    }
    const qs = cleanParams.toString();
    router.replace(qs ? `/workspace/balance?${qs}` : "/workspace/balance", {
      scroll: false,
    });
  }, [parsed.hasDisallowedParams, router, searchParams]);

  const handleApplyFilters = useCallback(
    (next: DriverBalanceFilters) => {
      router.push(buildBalanceHref(next), { scroll: false });
    },
    [router],
  );

  const handleResetFilters = useCallback(() => {
    router.push("/workspace/balance", { scroll: false });
  }, [router]);

  const filterStart = parsed.filters.start;
  const filterEnd = parsed.filters.end;
  const filterCurrency = parsed.filters.currency;

  const handleUnauthorized = useCallback(() => {
    clearDevice();
    const returnTo = buildBalanceHref({
      start: filterStart,
      end: filterEnd,
      currency: filterCurrency,
    });
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  }, [filterStart, filterEnd, filterCurrency]);

  if (scope.role !== "driver" || activeGrant.role !== "driver") {
    return (
      <AccessDeniedState
        title={en ? "Driver access required" : "يتطلب صلاحية سائق"}
        description={
          en
            ? "Shift balances are only available in an active driver workspace. Switch to a driver workspace or return to your overview."
            : "أرصدة الورديات متاحة فقط في مساحة عمل سائق نشطة. بدّل إلى مساحة عمل سائق أو عُد إلى نظرة عامة."
        }
        code="403"
        action={<Link href="/workspace">{en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}</Link>}
      />
    );
  }

  return (
    <DriverBalance
      key={`${session.id}:${activeGrant.id}`}
      grant={activeGrant}
      user={session}
      variant="workspace"
      start={parsed.filters.start}
      end={parsed.filters.end}
      currency={parsed.filters.currency}
      invalidFilterMessage={parsed.invalidMessage}
      onApplyFilters={handleApplyFilters}
      onResetFilters={handleResetFilters}
      onUnauthorized={handleUnauthorized}
      accountHref={accountHref}
    />
  );
}

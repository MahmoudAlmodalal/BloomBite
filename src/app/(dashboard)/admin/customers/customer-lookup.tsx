"use client";

import Link from "next/link";
import createClient from "openapi-fetch";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  AccessDeniedState,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FormCard,
  FormField,
  LoadingState,
  LtrValue,
  StatusBadge,
  useAdminShell,
} from "@/components/dashboard";
import { isAbortError, RequestError } from "@/components/dashboard/api";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import styles from "@/components/dashboard/shell-views.module.css";
import { clearDevice } from "@/components/identity/api";
import { Button } from "@/components/ui/button";
import type { components, paths } from "@/lib/api.generated";

type CustomerLookupResult = components["schemas"]["CustomerLookupResult"];

type LookupOutcome =
  | { kind: "found"; scopeKey: string; data: CustomerLookupResult }
  | { kind: "not_found"; scopeKey: string }
  | { kind: "invalid"; scopeKey: string; code: string }
  | { kind: "denied"; scopeKey: string }
  | { kind: "error"; scopeKey: string; status: number | null; code: string };

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function invalidMessage(en: boolean): string {
  return en
    ? "Enter a valid customer ID or a complete email address."
    : "أدخل رقم عميل صالحًا أو عنوان بريد إلكتروني كاملًا.";
}

function errorDescription(code: string, en: boolean): string {
  if (code === "retry") {
    return en
      ? "A transient conflict occurred. Retry the search safely."
      : "حدث تعارض مؤقت. أعد محاولة البحث بأمان.";
  }
  if (code === "too_large") {
    return en
      ? "The submitted lookup request was too large."
      : "حجم طلب البحث المرسل كبير جدًا.";
  }
  return en
    ? "The lookup service could not be reached. Retry your search."
    : "تعذّر الاتصال بخدمة البحث. أعد المحاولة.";
}

export function CustomerLookup() {
  const { session, overview, activeGrant, en } = useAdminShell();
  const queryInputId = useId();

  const canSupport = overview.capabilities.support;
  const scopeKey = `${session.id}:${activeGrant.id}`;

  const [query, setQuery] = useState("");
  const [busyScope, setBusyScope] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<LookupOutcome | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const epochRef = useRef(0);
  const lastQueryRef = useRef<string>("");

  // Keep sensitive search values out of shared URLs if arrived with query params.
  useEffect(() => {
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      epochRef.current += 1;
    };
  }, [scopeKey]);

  const busy = busyScope === scopeKey;
  const activeOutcome = outcome && outcome.scopeKey === scopeKey ? outcome : null;

  const executeLookup = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim();
      if (!trimmed) {
        setOutcome({ kind: "invalid", scopeKey, code: "invalid_query" });
        return;
      }

      lastQueryRef.current = trimmed;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const epoch = ++epochRef.current;

      setBusyScope(scopeKey);
      setOutcome(null);

      try {
        const csrfResponse = await fetch("/api/v1/auth/csrf", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!csrfResponse.ok) {
          throw new RequestError(csrfResponse.status, "csrf_failed");
        }
        const csrfData = (await csrfResponse.json()) as { csrfToken?: string };
        if (!csrfData.csrfToken) {
          throw new RequestError(500, "csrf_failed");
        }

        const { data, error, response } = await client.POST("/staff/customer-lookup", {
          body: {
            grant_id: activeGrant.id,
            query: trimmed,
          },
          headers: {
            "X-CSRFToken": csrfData.csrfToken,
            "X-Identity-ID": String(session.id),
          },
          signal: controller.signal,
        });

        if (controller.signal.aborted || epoch !== epochRef.current) return;

        if (!response.ok) {
          const code = errorCodeFromBody(error);
          if (response.status === 401) {
            clearDevice();
            window.location.replace(
              `/sign-in?returnTo=${encodeURIComponent("/admin/customers")}`,
            );
            return;
          }
          if (response.status === 403) {
            setOutcome({ kind: "denied", scopeKey });
            return;
          }
          if (response.status === 400) {
            setOutcome({ kind: "invalid", scopeKey, code });
            return;
          }
          if (response.status === 404) {
            setOutcome({ kind: "not_found", scopeKey });
            return;
          }
          setOutcome({
            kind: "error",
            scopeKey,
            status: response.status,
            code,
          });
          return;
        }

        if (!data) {
          setOutcome({ kind: "error", scopeKey, status: 500, code: "failed" });
          return;
        }

        setOutcome({ kind: "found", scopeKey, data });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) {
          return;
        }
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent("/admin/customers")}`,
          );
          return;
        }
        setOutcome({
          kind: "error",
          scopeKey,
          status: err instanceof RequestError ? err.status : null,
          code: err instanceof RequestError ? err.message : "unavailable",
        });
      } finally {
        if (epoch === epochRef.current) {
          setBusyScope(null);
        }
      }
    },
    [activeGrant.id, scopeKey, session.id],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    void executeLookup(query);
  };

  const handleClear = () => {
    controllerRef.current?.abort();
    epochRef.current += 1;
    lastQueryRef.current = "";
    setBusyScope(null);
    setQuery("");
    setOutcome(null);
  };

  if (!canSupport || activeOutcome?.kind === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Support permission required" : "مطلوب صلاحية الدعم"}
        description={
          en
            ? "Your platform role does not allow looking up customer accounts."
            : "صلاحية المنصة الخاصة بك لا تسمح بالبحث عن حسابات العملاء."
        }
        code="403"
        action={
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
        }
      />
    );
  }

  return (
    <div className={styles.stack}>
      <div className={styles.metaRow}>
        <div>
          <h2 className={baseStyles.cardTitle}>
            {en ? "Customer lookup" : "البحث عن عميل"}
          </h2>
          <p className={baseStyles.cardDescription}>
            {en
              ? "Find a verified customer using an exact customer ID or complete email address."
              : "ابحث عن عميل موثّق باستخدام رقم العميل الدقيق أو عنوان البريد الإلكتروني بالكامل."}
          </p>
        </div>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
          {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={styles.utilityLink} href="/api/v1/staff/console/support?legacy=1">
            {en ? "Legacy console" : "اللوحة الحالية"}
          </a>
        </div>
      </div>

      <FormCard
        title={en ? "Search criteria" : "معايير البحث"}
        description={
          en
            ? "Each search is recorded in the audit history. Search values are never added to the URL."
            : "يُسجّل كل بحث في سجل التدقيق. لا تُضاف قيم البحث إلى رابط الصفحة أبدًا."
        }
        busy={busy}
        onSubmit={handleSubmit}
        actions={
          <>
            <Button type="submit" variant="primary" size="md" width="content" loading={busy}>
              {en ? "Find customer" : "البحث عن العميل"}
            </Button>
            {(query || activeOutcome) && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                width="content"
                onClick={handleClear}
              >
                {en ? "Clear" : "مسح"}
              </Button>
            )}
          </>
        }
      >
        <FormField
          id={queryInputId}
          label={
            en ? "Customer ID or exact email address" : "رقم العميل أو البريد الإلكتروني بالكامل"
          }
          hint={
            en
              ? "Only exact matches for verified customer accounts are returned."
              : "تظهر المطابقات الدقيقة لحسابات العملاء الموثّقة فقط."
          }
          error={activeOutcome?.kind === "invalid" ? invalidMessage(en) : undefined}
          required
          span="full"
        >
          {controlProps => (
            <input
              {...controlProps}
              name="query"
              type="text"
              dir="ltr"
              maxLength={254}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                if (activeOutcome?.kind === "invalid") {
                  setOutcome(null);
                }
              }}
            />
          )}
        </FormField>
      </FormCard>

      {busy && (
        <LoadingState
          rows={2}
          label={en ? "Searching customer records…" : "جارٍ البحث في سجلات العملاء…"}
        />
      )}

      {!busy && activeOutcome?.kind === "not_found" && (
        <div role="status" aria-live="polite">
          <EmptyState
            title={en ? "No matching customer" : "لم يتم العثور على عميل مطابق"}
            description={
              en
                ? "Verify the customer ID or complete email address and try again."
                : "تحقق من رقم العميل أو عنوان البريد الإلكتروني بالكامل وحاول مجددًا."
            }
          />
        </div>
      )}

      {!busy && activeOutcome?.kind === "error" && (
        <ErrorRetryState
          title={en ? "Unable to complete lookup" : "تعذّر إتمام البحث"}
          description={errorDescription(activeOutcome.code, en)}
          errorCode={activeOutcome.status ? String(activeOutcome.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            if (lastQueryRef.current) {
              void executeLookup(lastQueryRef.current);
            }
          }}
        />
      )}

      {!busy && activeOutcome?.kind === "found" && (
        <section aria-live="polite">
          <DetailGrid
            title={
              en
                ? `Customer #${activeOutcome.data.customer_id}`
                : `العميل رقم ${activeOutcome.data.customer_id}`
            }
            description={
              en
                ? "Masked contact details scoped to support permissions."
                : "بيانات اتصال مخفية ومحدودة بصلاحية الدعم."
            }
            columns={3}
            items={[
              {
                key: "status",
                label: en ? "Account status" : "حالة الحساب",
                value: activeOutcome.data.active ? (
                  <StatusBadge tone="success">{en ? "Active" : "نشط"}</StatusBadge>
                ) : (
                  <StatusBadge tone="error">{en ? "Suspended" : "موقوف"}</StatusBadge>
                ),
              },
              {
                key: "email",
                label: en ? "Email" : "البريد الإلكتروني",
                value: <LtrValue mono>{activeOutcome.data.masked_email}</LtrValue>,
              },
              {
                key: "phone",
                label: en ? "Phone" : "الهاتف",
                value: <LtrValue mono>{activeOutcome.data.masked_phone}</LtrValue>,
              },
            ]}
          />
        </section>
      )}
    </div>
  );
}

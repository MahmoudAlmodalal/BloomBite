"use client";

import createClient from "openapi-fetch";
import { useEffect, useState } from "react";
import { DetailGrid, LtrValue, Money, StatusBadge } from "@/components/dashboard/detail";
import { AccessDeniedState, ErrorRetryState, LoadingState, NoticeBanner } from "@/components/dashboard/feedback";
import { Button } from "@/components/ui/button";
import type { operations, paths } from "@/lib/api.generated";
import styles from "./simulator.module.css";

const client = createClient<paths>({ baseUrl: "/api/v1", cache: "no-store", credentials: "omit" });
const path = "/payments/simulator/{attempt_id}/session";
type Snapshot = operations["readPaymentSimulator"]["responses"][200]["content"]["application/json"];
type Action = operations["submitPaymentSimulation"]["requestBody"]["content"]["application/json"]["action"];
type Props = { attemptId: string; lang: "ar" | "en"; theme: "light" | "dark" };

const labels = {
  approve: { en: "Approve", ar: "موافقة" },
  decline: { en: "Decline", ar: "رفض" },
  delay: { en: "Delay", ar: "تأخير التأكيد" },
  timeout: { en: "Timeout", ar: "انتهاء المهلة" },
};
const statuses = {
  pending: { en: "Pending", ar: "قيد الانتظار" },
  paid: { en: "Approved", ar: "تمت الموافقة" },
  failed: { en: "Declined", ar: "مرفوض" },
  timeout: { en: "Timed out", ar: "انتهت المهلة" },
};

async function exchange(attemptId: string, action?: Action, signal?: AbortSignal) {
  const params = { path: { attempt_id: attemptId } };
  try {
    const result = action
      ? await client.POST(path, { params, body: { action } })
      : await client.GET(path, { params, signal });
    if (result.data) return result.data;
    if (result.error?.error === "payment_unavailable") return "denied";
  } catch {
    // Never replay a write after an uncertain result. Offer a fresh read only.
  }
  return "retry";
}

export function Simulator({ attemptId, lang, theme }: Props) {
  const en = lang === "en";
  const [state, setState] = useState<Snapshot | "loading" | "denied" | "retry">("loading");
  const [busy, setBusy] = useState<Action | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void exchange(attemptId, undefined, signal).then(result => {
      if (!signal.aborted) setState(result);
    });
    return () => controller.abort();
  }, [attemptId]);

  async function submit(action?: Action) {
    if (busy) return;
    if (action) setBusy(action);
    else setState("loading");
    setState(await exchange(attemptId, action));
    setBusy(null);
  }

  return (
    <main className={styles.canvas} dir={en ? "ltr" : "rtl"} lang={lang} data-theme={theme}>
      <div className={styles.content}>
        <header>
          <strong lang="en">BloomBite</strong>
          <h1>{en ? "Payment simulator" : "محاكي الدفع"}</h1>
          <p>{en ? "Test only. No real money will move." : "للاختبار فقط. لن تُحوَّل أي أموال حقيقية."}</p>
        </header>
        {state === "loading" && <LoadingState label={en ? "Checking attempt…" : "جارٍ التحقق من المحاولة…"} />}
        {state === "denied" && (
          <AccessDeniedState title={en ? "Payment attempt unavailable" : "محاولة الدفع غير متاحة"} />
        )}
        {state === "retry" && (
          <ErrorRetryState title={en ? "Could not confirm the result" : "تعذّر تأكيد النتيجة"}
            retryLabel={en ? "Check attempt" : "تحقق من المحاولة"} onRetry={() => void submit()} />
        )}
        {typeof state === "object" && (
          <>
            <DetailGrid columns={2} items={[
              { key: "amount", label: en ? "Amount" : "المبلغ", value: <Money value={state.amount} currency={state.currency} size="lg" /> },
              { key: "net", label: en ? "Net captured" : "صافي المبلغ المحصّل", value: <Money value={state.net} currency={state.currency} size="lg" /> },
              { key: "method", label: en ? "Payment method" : "طريقة الدفع", value: <>
                {state.method === "apple_pay" ? "Apple Pay" : en ? "Electronic payment" : "دفع إلكتروني"}
                {state.masked_reference && state.method !== "apple_pay" && <> <LtrValue>{state.masked_reference}</LtrValue></>}
              </> },
              { key: "status", label: en ? "Provider status" : "حالة المزوّد",
                value: <StatusBadge tone="info">{statuses[state.provider_status][lang]}</StatusBadge> },
            ]} />
            {state.provider_status !== "pending" && (
              <NoticeBanner tone="info" role="status">
                {en ? "Return to your order in BloomBite and check payment status." : "عُد إلى طلبك في بلوم بايت وتحقق من حالة الدفع."}
              </NoticeBanner>
            )}
            {(state.provider_status === "pending" || state.provider_status === "timeout") && (
              <div className={styles.actions}>
                {(Object.keys(labels) as Action[]).map(action => (
                  <Button key={action} variant={action === "approve" ? "primary" : "outline"}
                    width="full" disabled={busy !== null} loading={busy === action}
                    onClick={() => void submit(action)}>
                    {labels[action][lang]}
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}

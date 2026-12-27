"use client";

import createClient from "openapi-fetch";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { components, paths } from "@/lib/api.generated";
import { api } from "@/components/identity/api";
import { AccessDeniedState, ErrorRetryState, LoadingState, NoticeBanner } from "../feedback";
import { FormField } from "../form";
import styles from "../shell-views.module.css";

export const client = createClient<paths>({
  baseUrl: "/api/v1",
  cache: "no-store",
  credentials: "same-origin",
});
export type Schemas = components["schemas"];
export type Scope = { en: boolean; grant: number; user: number };

type Result<T> = { response: Response; data?: T; error?: { error: string } };
type Save<T> = (header: { "X-Identity-ID": number; "X-CSRFToken": string }) => Promise<Result<T>>;
export type Controls<T> = { data: T; busy: boolean; save: (send: Save<T>) => void };

const messages: Record<string, [string, string]> = {
  code_taken: ["Choose a different offer code.", "اختر رمز عرض آخر."],
  invalid_promotion: [
    "Check the schedule, limits and funding. Shares must total 100%.",
    "تحقق من الفترة والحدود والتمويل. يجب أن يكون مجموع النسب 100٪.",
  ],
  reason_required: ["Enter the rejection reason.", "أدخل سبب الرفض."],
  invalid_window: ["Check the schedule and time zone.", "تحقق من الفترة والمنطقة الزمنية."],
  invalid_media: ["Use valid HTTPS image URLs.", "استخدم روابط صور HTTPS صالحة."],
  invalid_destination: [
    "Select a visible destination eligible for this offer.",
    "اختر وجهة متاحة ومؤهلة للعرض.",
  ],
  invalid_campaign: ["Choose an approved campaign.", "اختر حملة معتمدة."],
};

export function Board<T>({
  en,
  user,
  load,
  refreshAfterSave = false,
  children: Content,
}: {
  en: boolean;
  user: number;
  load: (signal: AbortSignal, saved?: T) => Promise<Result<T>>;
  refreshAfterSave?: boolean;
  children: (props: Controls<T>) => ReactNode;
}) {
  const [data, setData] = useState<T>();
  const [status, setStatus] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef(false);
  const active = useRef<AbortSignal | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller.signal;
    load(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setStatus(result.response.status);
        setData(result.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus(503);
      });
    return () => {
      controller.abort();
    };
  }, [load]);

  const save = useCallback(
    async (send: Save<T>) => {
      const signal = active.current;
      if (!signal || signal.aborted || pending.current) return;
      pending.current = true;
      setSaving(true);
      setNotice("");
      try {
        const token = await api<{ csrfToken: string }>("auth/csrf");
        if (signal.aborted) return;
        const result = await send({ "X-Identity-ID": user, "X-CSRFToken": token.csrfToken });
        if (signal.aborted) return;
        if (result.response.ok && result.data) {
          // POST returns an unfiltered first page. Refresh filtered queues with
          // a read only, even if the saved record no longer matches the filter.
          const current = refreshAfterSave ? await load(signal, result.data) : result;
          if (signal.aborted) return;
          setStatus(current.response.status);
          setData(current.data);
          setNotice("saved");
        } else if (result.response.status === 400) {
          setNotice(result.error?.error ?? "invalid");
        } else {
          setStatus(result.response.status);
        }
      } catch {
        if (!signal.aborted) setStatus(503);
      } finally {
        pending.current = false;
        setSaving(false);
      }
    },
    [user, load, refreshAfterSave],
  );

  if (!status) return <LoadingState label={en ? "Loading…" : "جارٍ التحميل…"} />;
  if (status === 401 || status === 403) {
    return <AccessDeniedState title={en ? "Access denied" : "الوصول مرفوض"} />;
  }
  if (!data || status !== 200) {
    return (
      <ErrorRetryState
        title={en ? "Reload to check the latest state" : "أعد التحميل للتحقق من آخر حالة"}
        description={
          en
            ? "Check the current record before taking another action."
            : "تحقّق من السجل الحالي قبل تنفيذ إجراء آخر."
        }
        retryLabel={en ? "Reload" : "إعادة التحميل"}
        onRetry={() => window.location.reload()}
      />
    );
  }
  return (
    <div className={styles.stack}>
      {notice === "saved" ? (
        <NoticeBanner tone="success">{en ? "Saved" : "تم الحفظ"}</NoticeBanner>
      ) : (
        notice && (
          <NoticeBanner tone="error">
            {messages[notice]?.[en ? 0 : 1] ?? (en ? "Check the fields." : "تحقق من الحقول.")}
          </NoticeBanner>
        )
      )}
      <Content data={data} busy={saving} save={save} />
    </div>
  );
}

export function Choice({
  name,
  label,
  options,
  value,
  blank,
}: {
  name: string;
  label: string;
  options: Schemas["PromotionOption"][];
  value?: string | string[];
  blank?: string;
}) {
  const multiple = Array.isArray(value);
  return (
    <FormField id={name} label={label} required={!blank && !multiple}>
      {(props) => (
        <select {...props} name={name} multiple={multiple} defaultValue={value ?? ""}>
          {!multiple && <option value="">{blank ?? "—"}</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FormField>
  );
}

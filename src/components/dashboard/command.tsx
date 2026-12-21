"use client";

import createClient from "openapi-fetch";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { paths } from "@/lib/api.generated";
import { useAdminShell } from "./admin-shell";
import { Button } from "@/components/ui/button";
import { NoticeBanner } from "./feedback";
import styles from "./dashboard.module.css";

export const dashboard = createClient<paths>({ baseUrl: "/api/v1", cache: "no-store" });

export function useQueue<T>(resource: string, allowed: boolean, load: (signal: AbortSignal) => Promise<T>) {
  const { reads, scopeKey } = useAdminShell();
  const [tick, retry] = useState(0);
  const key = scopeKey + ":" + resource + ":" + tick;
  const read = useEffectEvent(load);
  const [result, setResult] = useState<{ key: string; data?: T; failed?: boolean }>();
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    reads.read(scopeKey, resource, signal => read(signal), controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, failed: true });
    });
    return () => controller.abort();
  }, [allowed, key, reads, scopeKey, resource]);
  return { ...(result?.key === key ? result : {}), retry: () => retry(v => v + 1) };
}

export function Command({ title, send, children }: {
  title: string;
  children?: ReactNode;
  send: (form: FormData, params: { header: { "X-CSRFToken": string; "X-Identity-ID": number } }) =>
    Promise<{ response: Response; error?: unknown }>;
}) {
  const { session, en, reads } = useAdminShell();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const locked = useRef(false);
  return <form className={styles.surfaceCard} onSubmit={async event => {
    event.preventDefault();
    if (locked.current || uncertain || !window.confirm(title + (en ? "?" : "؟"))) return;
    const values = new FormData(event.currentTarget);
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const token = await fetch("/api/v1/auth/csrf", { cache: "no-store" });
      const { csrfToken } = await token.json();
      if (!token.ok || !csrfToken) throw new Error();
      const { response, error } = await send(values, { header: {
        "X-CSRFToken": csrfToken, "X-Identity-ID": session.id,
      } });
      if (response.ok) {
        reads.clear();
        location.reload();
        return;
      }
      if (response.status >= 500 || response.status === 409) throw new Error();
      const code = error && typeof error === "object" && "error" in error ? String(error.error) : response.status;
      setMessage((en ? "Request declined · " : "رُفض الطلب · ") + code);
    } catch {
      setUncertain(true);
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }}>
    <fieldset disabled={busy || uncertain} className={styles.formGrid}>
      {children}
      <Button type="submit" size="md" loading={busy}>{title}</Button>
    </fieldset>
    {message && <NoticeBanner tone="error">{message}</NoticeBanner>}
    {uncertain && <NoticeBanner tone="warning" role="alert"
      action={<Button type="button" onClick={() => location.reload()}>{en ? "Reload" : "تحديث"}</Button>}>
      {en ? "Check the latest record before submitting again." : "تحقق من أحدث سجل قبل الإرسال مجددًا."}
    </NoticeBanner>}
  </form>;
}

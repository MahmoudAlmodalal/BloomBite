"use client";

import { PushPreferences } from "./push-preferences";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, appRoot, RequestError } from "@/components/identity/api";
import {
  decodeInboxEntries,
  inboxApiPath,
  inboxKindLabel,
  orderAlertHref,
  resolveInboxFilter,
  type InboxEntry,
  type InboxFilter,
  type InboxLocale,
} from "@/lib/inbox";
import styles from "./inbox.module.css";

type Props = {
  locale: InboxLocale;
  theme?: "light" | "dark";
};

const FILTERS: readonly InboxFilter[] = ["all", "unread"];

function formatTimestamp(iso: string, locale: InboxLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale === "ar" ? "ar-EG" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function InboxShell({
  locale,
  theme = "light",
  children,
}: Props & { children: React.ReactNode }) {
  const en = locale === "en";
  return (
    <main className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.frame}>{children}</div>
    </main>
  );
}

function InboxContent({ locale, theme = "light" }: Props) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  const searchParams = useSearchParams();
  const initialFilter = resolveInboxFilter(searchParams.get("filter"));

  const [filter, setFilter] = useState<InboxFilter>(initialFilter);
  const [reloadTick, setReloadTick] = useState(0);
  const [entries, setEntries] = useState<InboxEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<"unauthorized" | "offline" | "failed" | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [failedIds, setFailedIds] = useState<Record<string, string>>({});

  const requestGen = useRef(0);
  const authGen = useRef(0);
  const filterRef = useRef<InboxFilter>(initialFilter);

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  const applyFetch = useCallback((activeFilter: InboxFilter) => {
    const requestId = ++requestGen.current;
    const currentAuth = authGen.current;
    api<unknown>(inboxApiPath(locale, activeFilter))
      .then(payload => {
        if (requestGen.current !== requestId || authGen.current !== currentAuth) return;
        setEntries(decodeInboxEntries(payload));
        setErrorCode(null);
        setFailedIds({});
      })
      .catch(err => {
        if (requestGen.current !== requestId || authGen.current !== currentAuth) return;
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          authGen.current += 1;
          setEntries([]);
          setFailedIds({});
          setErrorCode("unauthorized");
        } else {
          setErrorCode("failed");
        }
      })
      .finally(() => {
        if (requestGen.current === requestId) setLoading(false);
      });
  }, [locale]);

  const triggerRefresh = useCallback(() => {
    setLoading(true);
    setReloadTick(tick => tick + 1);
  }, []);

  useEffect(() => {
    applyFetch(filter);
  }, [filter, reloadTick, applyFetch]);

  useEffect(() => {
    function handleOffline() {
      requestGen.current += 1;
      setLoading(false);
      setErrorCode(prev => (prev === "unauthorized" ? prev : "offline"));
    }
    function handleOnline() {
      setLoading(true);
      applyFetch(filterRef.current);
    }
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      requestGen.current += 1;
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [applyFetch]);

  function handleFilter(next: InboxFilter) {
    if (next === filter) return;
    setEntries([]);
    setErrorCode(null);
    setFailedIds({});
    setLoading(true);
    setFilter(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "unread") params.set("filter", "unread");
    else params.delete("filter");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }

  async function markRead(id: string) {
    if (busyIds[id]) return;
    const currentAuth = authGen.current;
    setBusyIds(prev => ({ ...prev, [id]: true }));
    setFailedIds(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      await api<unknown>("account/inbox/read", { id });
      if (authGen.current !== currentAuth) return;
      setEntries(prev => (
        filterRef.current === "unread"
          ? prev.filter(entry => entry.id !== id)
          : prev.map(entry => (entry.id === id ? { ...entry, read: true } : entry))
      ));
    } catch (err) {
      if (authGen.current !== currentAuth) return;
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        requestGen.current += 1;
        authGen.current += 1;
        setEntries([]);
        setFailedIds({});
        setErrorCode("unauthorized");
      } else if (err instanceof RequestError && err.status === 404) {
        setFailedIds(prev => ({
          ...prev,
          [id]: en
            ? "This alert is no longer available."
            : "لم يعد هذا التنبيه متاحًا.",
        }));
        triggerRefresh();
      } else {
        setFailedIds(prev => ({
          ...prev,
          [id]: en
            ? "Could not mark this alert as read. Try again."
            : "تعذّر تحديد هذا التنبيه كمقروء. حاول مجددًا.",
        }));
      }
    } finally {
      setBusyIds(prev => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  function dismissFailure(id: string) {
    setFailedIds(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  const returnTarget = filter === "unread" ? "/inbox?filter=unread" : "/inbox";
  const signInHref = `${root}/sign-in?returnTo=${encodeURIComponent(returnTarget)}`;
  const showLoadedEntries = errorCode !== "unauthorized" && entries.length > 0;

  return (
    <InboxShell locale={locale} theme={theme}>
      <header className={styles.header}>
        <Link className={styles.navButton} href={`${root}/account`}>
          {en ? "Account" : "حسابي"}
        </Link>
        <h1 className={styles.title}>{en ? "Inbox" : "صندوق الوارد"}</h1>
        <button
          type="button"
          className={styles.navButton}
          disabled={loading}
          onClick={triggerRefresh}
        >
          {en ? "Refresh" : "تحديث"}
        </button>
      </header>

      {!loading && !errorCode && <PushPreferences locale={locale} />}

      <div className={styles.filters} role="group" aria-label={en ? "Filter inbox" : "تصفية صندوق الوارد"}>
        {FILTERS.map(value => (
          <button
            key={value}
            type="button"
            className={styles.filterChip}
            aria-pressed={filter === value}
            onClick={() => handleFilter(value)}
          >
            {value === "all"
              ? (en ? "All" : "الكل")
              : (en ? "Unread" : "غير المقروءة")}
          </button>
        ))}
      </div>

      {showLoadedEntries && (errorCode === "offline" || errorCode === "failed") && (
        <p className={styles.banner} role="status">
          {errorCode === "offline"
            ? (en
              ? "You are offline. Showing last loaded alerts — refresh after reconnecting."
              : "أنت غير متصل. نعرض آخر التنبيهات المحمّلة — حدّث بعد عودة الاتصال.")
            : (en
              ? "Could not refresh alerts. Showing last loaded alerts."
              : "تعذّر تحديث التنبيهات. نعرض آخر التنبيهات المحمّلة.")}
        </p>
      )}

      <section aria-live="polite" aria-label={en ? "Inbox alerts" : "تنبيهات صندوق الوارد"}>
        {loading && entries.length === 0 && (
          <div className={styles.stateBox}>
            <p>{en ? "Loading inbox…" : "جارٍ تحميل صندوق الوارد…"}</p>
          </div>
        )}

        {!loading && errorCode === "unauthorized" && (
          <div className={styles.stateBox}>
            <h2>{en ? "Sign in required" : "يلزم تسجيل الدخول"}</h2>
            <p>
              {en
                ? "Sign in with your customer account to view your inbox alerts."
                : "سجّل الدخول بحساب العميل لعرض تنبيهات صندوق الوارد."}
            </p>
            <Link className={styles.primaryAction} href={signInHref}>
              {en ? "Sign in" : "تسجيل الدخول"}
            </Link>
          </div>
        )}

        {!loading && !showLoadedEntries && (errorCode === "offline" || errorCode === "failed") && (
          <div className={styles.stateBox} role="alert">
            <h2>{en ? "Could not load inbox" : "تعذّر تحميل صندوق الوارد"}</h2>
            <p>
              {en
                ? "Check your connection and try refreshing your alerts."
                : "تحقّق من الاتصال وأعد المحاولة لتحديث التنبيهات."}
            </p>
            <button type="button" className={styles.primaryAction} onClick={triggerRefresh}>
              {en ? "Retry" : "إعادة المحاولة"}
            </button>
          </div>
        )}

        {!loading && !errorCode && entries.length === 0 && (
          <div className={styles.stateBox}>
            <h2>
              {filter === "unread"
                ? (en ? "No unread alerts" : "لا توجد تنبيهات غير مقروءة")
                : (en ? "No alerts yet" : "لا توجد تنبيهات بعد")}
            </h2>
            <p>
              {filter === "unread"
                ? (en
                  ? "You are all caught up on your order updates."
                  : "اطّلعت على جميع تحديثات طلباتك.")
                : (en
                  ? "Order acceptance, delivery, and refund updates will appear here."
                  : "ستظهر هنا تحديثات قبول الطلب والتوصيل والاسترداد.")}
            </p>
          </div>
        )}

        {showLoadedEntries && (
          <ul className={styles.list}>
            {entries.map(entry => {
              const orderHref = orderAlertHref(root, entry.order_id);
              const busy = Boolean(busyIds[entry.id]);
              const failure = failedIds[entry.id];

              return (
                <li key={entry.id}>
                  <article
                    className={styles.card}
                    data-entry-id={entry.id}
                    data-read={entry.read ? "true" : "false"}
                  >
                    <div className={styles.cardHeader}>
                      <div className={styles.badges}>
                        <span className={styles.badge}>
                          {inboxKindLabel(entry.kind, locale)}
                        </span>
                        <span className={`${styles.badge} ${entry.read ? "" : styles.unreadBadge}`}>
                          {entry.read
                            ? (en ? "Read" : "مقروء")
                            : (en ? "Unread" : "غير مقروء")}
                        </span>
                      </div>
                      <time className={styles.meta} dateTime={entry.created_at}>
                        {formatTimestamp(entry.created_at, locale)}
                      </time>
                    </div>

                    <p className={styles.message} dir="auto">{entry.message}</p>

                    {entry.case_reference && (
                      <p className={styles.meta}>
                        {en ? "Case reference" : "مرجع الحالة"}:{" "}
                        <bdi dir="ltr">{entry.case_reference}</bdi>
                      </p>
                    )}

                    <div className={styles.actions}>
                      {entry.case_reference && (
                        <Link className={styles.primaryAction} href={`${root}/help?case=${encodeURIComponent(entry.case_reference)}`}>
                          {en ? "View case" : "عرض الحالة"}
                        </Link>
                      )}
                      {orderHref && (
                        <Link className={styles.primaryAction} href={orderHref}>
                          {en ? "View order" : "عرض الطلب"}
                        </Link>
                      )}
                      {!entry.read && (
                        <button
                          type="button"
                          className={styles.secondaryAction}
                          disabled={busy}
                          onClick={() => void markRead(entry.id)}
                        >
                          {en ? "Mark read" : "تحديد كمقروء"}
                        </button>
                      )}
                    </div>

                    {failure && (
                      <div className={styles.inlineError} role="alert">
                        <span>{failure}</span>
                        <button
                          type="button"
                          className={styles.inlineLink}
                          disabled={busy}
                          onClick={() => void markRead(entry.id)}
                        >
                          {en ? "Retry" : "إعادة المحاولة"}
                        </button>
                        <button
                          type="button"
                          className={styles.inlineLink}
                          onClick={() => dismissFailure(entry.id)}
                        >
                          {en ? "Dismiss" : "إغلاق"}
                        </button>
                      </div>
                    )}
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </InboxShell>
  );
}

export function InboxPage(props: Props) {
  const en = props.locale === "en";
  return (
    <Suspense
      fallback={
        <InboxShell {...props}>
          <div className={styles.stateBox}>
            <p role="status">{en ? "Loading inbox…" : "جارٍ تحميل صندوق الوارد…"}</p>
          </div>
        </InboxShell>
      }
    >
      <InboxContent {...props} />
    </Suspense>
  );
}

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, RequestError, sessionChannel } from "@/components/identity/api";
import { qaPreviews } from "@/lib/qa-preview";
import {
  decodePushOpenResult,
  decodePushPreferences,
  decodePushTestPayload,
  genericLockScreenPreview,
  isCanonicalUuid,
  isValidDeviceToken,
  normalizeBrowserPermission,
  PUSH_DEVICE_PATH,
  PUSH_DEVICE_REMOVE_PATH,
  PUSH_DEVICE_STORAGE_KEY,
  PUSH_OPEN_PATH,
  PUSH_PREFERENCES_PATH,
  PUSH_TEST_PATH,
  safePushDestination,
  type PushLocale,
  type PushPermission,
  type PushPreferencesState,
} from "@/lib/push";
import styles from "./push-preferences.module.css";

type Props = {
  locale: PushLocale;
};

function readBrowserPermission(): PushPermission {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return normalizeBrowserPermission(Notification.permission);
}

function getOrCreateDeviceToken(): string | null {
  try {
    const existing = sessionStorage.getItem(PUSH_DEVICE_STORAGE_KEY);
    if (isValidDeviceToken(existing)) return existing;
    const rawId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 18)}`;
    const token = `web-${rawId}`;
    if (!isValidDeviceToken(token)) return null;
    sessionStorage.setItem(PUSH_DEVICE_STORAGE_KEY, token);
    return token;
  } catch {
    return null;
  }
}

function readStoredDeviceToken(): string | null {
  try {
    const existing = sessionStorage.getItem(PUSH_DEVICE_STORAGE_KEY);
    return isValidDeviceToken(existing) ? existing : null;
  } catch {
    return null;
  }
}

function clearStoredDeviceToken(): void {
  try {
    sessionStorage.removeItem(PUSH_DEVICE_STORAGE_KEY);
  } catch {
    /* Storage may be disabled. */
  }
}

export function PushPreferences({ locale }: Props) {
  const operationalDescription = useId();
  const promotionalDescription = useId();
  const browserDescription = useId();
  const en = locale === "en";
  const inboxRoot = en ? "/en" : "";

  const [prefs, setPrefs] = useState<PushPreferencesState | null>(null);
  const testAlertsAvailable = qaPreviews && prefs !== null && prefs.delivery_enabled !== false;
  const [permission, setPermission] = useState<PushPermission>("unsupported");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const authGen = useRef(0);
  const checkedPushOpen = useRef(false);

  const applyLoadedPayload = useCallback((payload: unknown, currentAuth: number) => {
    if (authGen.current !== currentAuth) return;
    setPermission(readBrowserPermission());
    const decoded = decodePushPreferences(payload);
    if (!decoded) {
      setErrorText(
        en
          ? "Could not read alert preferences. Your inbox still works normally."
          : "تعذّر قراءة تفضيلات التنبيهات. صندوق الوارد يعمل كالمعتاد.",
      );
      setLoading(false);
      return;
    }
    setPrefs(decoded);
    setUnauthorized(false);
    setErrorText(null);
    setLoading(false);
  }, [en]);

  const applyLoadError = useCallback((err: unknown, currentAuth: number) => {
    if (authGen.current !== currentAuth) return;
    setPermission(readBrowserPermission());
    if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
      authGen.current += 1;
      setPrefs(null);
      setUnauthorized(true);
      setErrorText(null);
      setLoading(false);
      return;
    }
    setErrorText(
      en
        ? "Alert preferences are unavailable right now. Your inbox still works normally."
        : "تفضيلات التنبيهات غير متاحة حاليًا. صندوق الوارد يعمل كالمعتاد.",
    );
    setLoading(false);
  }, [en]);

  const loadPreferences = useCallback(async () => {
    const currentAuth = authGen.current;
    setLoading(true);
    setPermission(readBrowserPermission());
    try {
      const payload = await api<unknown>(PUSH_PREFERENCES_PATH);
      applyLoadedPayload(payload, currentAuth);
    } catch (err) {
      applyLoadError(err, currentAuth);
    }
  }, [applyLoadError, applyLoadedPayload]);

  useEffect(() => {
    let cancelled = false;
    const currentAuth = authGen.current;
    void api<unknown>(PUSH_PREFERENCES_PATH)
      .then((payload) => {
        if (!cancelled) applyLoadedPayload(payload, currentAuth);
      })
      .catch((err) => {
        if (!cancelled) applyLoadError(err, currentAuth);
      });
    return () => {
      cancelled = true;
    };
  }, [applyLoadError, applyLoadedPayload]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== sessionChannel) return;
      authGen.current += 1;
      clearStoredDeviceToken();
      setPrefs(null);
      setStatusText(null);
      setErrorText(null);
      void loadPreferences();
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [loadPreferences]);

  // If the user opened a generic test push link, recheck recipient access with the backend.
  useEffect(() => {
    if (!testAlertsAvailable || checkedPushOpen.current || unauthorized || loading || !prefs) return;
    const params = new URLSearchParams(window.location.search);
    const pushId = params.get("push_id");
    if (!pushId || !isCanonicalUuid(pushId)) return;
    checkedPushOpen.current = true;

    const currentAuth = authGen.current;
    void api<unknown>(PUSH_OPEN_PATH, { id: pushId })
      .then((payload) => {
        if (authGen.current !== currentAuth) return;
        const result = decodePushOpenResult(payload);
        if (!result) return;
        const nextDestination = safePushDestination(result.destination, inboxRoot);
        if (nextDestination !== `${inboxRoot}/inbox`) {
          window.location.assign(nextDestination);
        }
      })
      .catch((err) => {
        if (authGen.current !== currentAuth) return;
        if (err instanceof RequestError && (err.status === 401 || err.status === 403 || err.status === 404)) {
          setStatusText(
            en
              ? "That alert belongs to another session or is no longer available."
              : "هذا التنبيه يخص جلسة أخرى أو لم يعد متاحًا.",
          );
        }
      });
  }, [en, inboxRoot, loading, prefs, testAlertsAvailable, unauthorized]);

  async function updatePreference(patch: { operational_enabled?: boolean; promotional_enabled?: boolean }) {
    if (busy || !prefs) return;
    const currentAuth = authGen.current;
    setBusy(true);
    setErrorText(null);
    setStatusText(null);
    try {
      const payload = await api<unknown>(PUSH_PREFERENCES_PATH, patch);
      if (authGen.current !== currentAuth) return;
      const decoded = decodePushPreferences(payload);
      if (decoded) setPrefs(decoded);
    } catch (err) {
      if (authGen.current !== currentAuth) return;
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        authGen.current += 1;
        setPrefs(null);
        setUnauthorized(true);
      } else {
        setErrorText(
          en
            ? "Could not save alert preference. Try again."
            : "تعذّر حفظ تفضيل التنبيهات. حاول مجددًا.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function enableBrowserAlerts() {
    if (busy) return;
    const current = readBrowserPermission();
    setPermission(current);
    if (current === "unsupported") {
      setStatusText(
        en
          ? "Browser notifications are unavailable here. Your inbox still receives every update."
          : "إشعارات المتصفح غير متاحة هنا. سيستمر صندوق الوارد في استقبال كل التحديثات.",
      );
      return;
    }

    const token = getOrCreateDeviceToken();
    if (!token) {
      setErrorText(
        en
          ? "Browser storage is unavailable. You can still use your inbox."
          : "تخزين المتصفح غير متاح. يمكنك متابعة استخدام صندوق الوارد.",
      );
      return;
    }

    const currentAuth = authGen.current;
    setBusy(true);
    setErrorText(null);
    setStatusText(null);
    try {
      // Request browser permission strictly inside this user-initiated context.
      const nextPermission = current === "default"
        ? normalizeBrowserPermission(await Notification.requestPermission())
        : current;
      setPermission(nextPermission);
      const syncState = nextPermission === "granted" || nextPermission === "denied"
        ? nextPermission
        : "default";

      const payload = await api<unknown>(PUSH_DEVICE_PATH, {
        device_token: token,
        platform: "web",
        permission_state: syncState,
        locale,
      });
      if (authGen.current !== currentAuth) return;
      const decoded = decodePushPreferences(payload);
      if (decoded) setPrefs(decoded);

      if (nextPermission === "granted" && decoded?.device?.active) {
        setStatusText(
          en
            ? "Browser alerts are enabled on the test channel with generic lock-screen text."
            : "تم تفعيل إشعارات المتصفح على قناة الاختبار بنص عام على شاشة القفل.",
        );
      } else if (nextPermission === "denied") {
        setStatusText(
          en
            ? "Notifications are blocked in your browser. Your inbox still receives every update."
            : "الإشعارات محظورة في المتصفح. سيستمر صندوق الوارد في استقبال كل التحديثات.",
        );
      }
    } catch (err) {
      if (authGen.current !== currentAuth) return;
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        authGen.current += 1;
        setPrefs(null);
        setUnauthorized(true);
      } else {
        setErrorText(
          en
            ? "Could not update browser alert registration. Your inbox still works normally."
            : "تعذّر تحديث تسجيل إشعارات المتصفح. صندوق الوارد يعمل كالمعتاد.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function disableBrowserAlerts() {
    if (busy) return;
    const currentAuth = authGen.current;
    const token = readStoredDeviceToken();
    setBusy(true);
    setErrorText(null);
    setStatusText(null);
    try {
      await api<unknown>(PUSH_DEVICE_REMOVE_PATH, token ? { device_token: token } : {});
      if (authGen.current !== currentAuth) return;
      clearStoredDeviceToken();
      setPrefs((prev) => (prev ? { ...prev, device: null } : prev));
      setStatusText(
        en
          ? "Removed this browser from push alerts. Your inbox remains available."
          : "تمت إزالة هذا المتصفح من الإشعارات الفورية. صندوق الوارد لا يزال متاحًا.",
      );
    } catch (err) {
      if (authGen.current !== currentAuth) return;
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        authGen.current += 1;
        setPrefs(null);
        setUnauthorized(true);
      } else {
        setErrorText(
          en
            ? "Could not remove this browser right now. Try again."
            : "تعذّر إزالة هذا المتصفح حاليًا. حاول مجددًا.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendTestAlert() {
    if (busy || !prefs?.device?.active) return;
    const currentAuth = authGen.current;
    setBusy(true);
    setErrorText(null);
    setStatusText(null);
    try {
      const payload = await api<unknown>(PUSH_TEST_PATH, { category: "operational" });
      if (authGen.current !== currentAuth) return;
      const decoded = decodePushTestPayload(payload);
      const preview = decoded ?? genericLockScreenPreview(locale, "operational");

      if (readBrowserPermission() === "granted" && typeof Notification !== "undefined") {
        const note = new Notification(preview.title, {
          body: preview.body,
          tag: "bloombite-test-alert",
        });
        note.onclick = () => {
          window.focus();
          window.location.assign(safePushDestination(decoded?.destination, inboxRoot));
          note.close();
        };
      }
      setStatusText(
        en
          ? `Test alert sent (generic lock-screen text): "${preview.body}"`
          : `تم إرسال تنبيه اختباري (نص عام لشاشة القفل): "${preview.body}"`,
      );
    } catch (err) {
      if (authGen.current !== currentAuth) return;
      if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
        authGen.current += 1;
        setPrefs(null);
        setUnauthorized(true);
      } else if (err instanceof RequestError && err.status === 409) {
        setStatusText(
          en
            ? "Enable browser alerts and operational alerts first to send a test alert."
            : "فعّل إشعارات المتصفح والتنبيهات التشغيلية أولًا لإرسال تنبيه اختباري.",
        );
      } else {
        setErrorText(
          en
            ? "Could not send a test alert right now. Your inbox still works normally."
            : "تعذّر إرسال تنبيه اختباري حاليًا. صندوق الوارد يعمل كالمعتاد.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (unauthorized) return null;

  const deviceActive = Boolean(prefs?.device?.active) && permission === "granted";

  return (
    <section
      className={styles.panel}
      lang={locale}
      dir={en ? "ltr" : "rtl"}
      aria-label={en ? "Push alert preferences" : "تفضيلات الإشعارات الفورية"}
    >
      <div className={styles.header}>
        <h2 className={styles.heading}>
          {en ? "Alert preferences" : "تفضيلات التنبيهات"}
        </h2>
        {testAlertsAvailable && <span className={styles.badge}>
          {en ? "Test channel" : "قناة اختبار"}
        </span>}
      </div>

      <p id={browserDescription} className={styles.description}>
        {!testAlertsAvailable ? (en
          ? "Browser delivery is unavailable. You can still manage preferences and read updates in your inbox."
          : "إشعارات المتصفح غير متاحة. يمكنك إدارة التفضيلات وقراءة التحديثات في صندوق الوارد.") : en
          ? "Alerts run on a test channel until live credentials and consent text are approved. Lock-screen text stays generic and access is rechecked when opened."
          : "تعمل التنبيهات عبر قناة اختبار حتى اعتماد بيانات الاتصال ونص الموافقة. يبقى نص شاشة القفل عامًا ويُعاد التحقق من الصلاحية عند الفتح."}
      </p>

      {loading && !prefs && (
        <p className={styles.notice} role="status">
          {en ? "Loading alert preferences…" : "جارٍ تحميل تفضيلات التنبيهات…"}
        </p>
      )}

      {errorText && (
        <div className={styles.error} role="alert">
          <span>{errorText}</span>
          <button
            type="button"
            className={styles.inlineLink}
            disabled={busy}
            onClick={() => void loadPreferences()}
          >
            {en ? "Retry" : "إعادة المحاولة"}
          </button>
        </div>
      )}

      {prefs && (
        <>
          <div className={styles.rows}>
            <div className={styles.row}>
              <div className={styles.rowText}>
                <span className={styles.rowTitle}>
                  {en ? "Operational alerts" : "التنبيهات التشغيلية"}
                </span>
                <span id={operationalDescription} className={styles.rowNote}>
                  {en
                    ? "Order acceptance, delivery, and account updates. Saved independently across sessions."
                    : "تحديثات قبول الطلب والتوصيل والحساب. تُحفظ بشكل مستقل عبر الجلسات."}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-describedby={operationalDescription}
                aria-checked={prefs.operational_enabled}
                aria-label={en ? "Operational alerts" : "التنبيهات التشغيلية"}
                className={styles.switch}
                disabled={busy}
                onClick={() => void updatePreference({ operational_enabled: !prefs.operational_enabled })}
              >
                {prefs.operational_enabled ? (en ? "On" : "مفعّل") : (en ? "Off" : "متوقف")}
              </button>
            </div>

            <div className={styles.row}>
              <div className={styles.rowText}>
                <span className={styles.rowTitle}>
                  {en ? "Promotional offers" : "العروض الترويجية"}
                </span>
                <span id={promotionalDescription} className={styles.rowNote}>
                  {en
                    ? "Requires explicit opt-in. Off by default and independent from operational alerts."
                    : "تتطلب موافقة صريحة. متوقفة افتراضيًا ومستقلة عن التنبيهات التشغيلية."}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-describedby={promotionalDescription}
                aria-checked={prefs.promotional_enabled}
                aria-label={en ? "Promotional offers" : "العروض الترويجية"}
                className={styles.switch}
                disabled={busy}
                onClick={() => void updatePreference({ promotional_enabled: !prefs.promotional_enabled })}
              >
                {prefs.promotional_enabled ? (en ? "On" : "مفعّل") : (en ? "Off" : "متوقف")}
              </button>
            </div>
          </div>

          {testAlertsAvailable && permission === "unsupported" && (
            <p className={styles.notice}>
              {en
                ? "Browser notifications are unavailable here. Your inbox stays available for all updates."
                : "إشعارات المتصفح غير متاحة هنا. صندوق الوارد متاح دائمًا لجميع التحديثات."}
            </p>
          )}

          {testAlertsAvailable && permission === "denied" && (
            <p role="status" className={styles.notice}>
              {en
                ? "Notifications are blocked in browser settings. You can still manage preferences and use your inbox."
                : "الإشعارات محظورة في إعدادات المتصفح. لا يزال بإمكانك إدارة التفضيلات واستخدام صندوق الوارد."}
            </p>
          )}

          {testAlertsAvailable && permission !== "unsupported" && (
            <div className={styles.actions}>
              {!deviceActive && permission !== "denied" && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={busy}
                  aria-describedby={browserDescription}
                  onClick={() => void enableBrowserAlerts()}
                >
                  {en ? "Enable browser alerts" : "تفعيل إشعارات المتصفح"}
                </button>
              )}

              {prefs.device && (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={busy}
                  onClick={() => void disableBrowserAlerts()}
                >
                  {en ? "Remove this browser" : "إزالة هذا المتصفح"}
                </button>
              )}

              {deviceActive && prefs.operational_enabled && (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={busy}
                  onClick={() => void sendTestAlert()}
                >
                  {en ? "Send test alert" : "إرسال تنبيه اختباري"}
                </button>
              )}
            </div>
          )}

          {statusText && (
            <p className={styles.notice} role="status">
              {statusText}
            </p>
          )}
        </>
      )}
    </section>
  );
}

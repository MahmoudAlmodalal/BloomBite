"use client";

import createClient from "openapi-fetch";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import type { paths } from "@/lib/api.generated";
import { useAdminShell } from "./admin-shell";
import type { StaffRestaurantDetail } from "./api";
import { ConfirmDialog } from "./dialog";
import { ConflictBanner, NoticeBanner } from "./feedback";
import { FormField } from "./form";
import baseStyles from "./dashboard.module.css";
import shellStyles from "./shell-views.module.css";

type VisibilityAction = "publish" | "unpublish" | "suspend" | "restore";
type ReasonAction = Exclude<VisibilityAction, "publish">;

type BannerState =
  | { kind: "success"; action: VisibilityAction }
  | { kind: "conflict"; code: string }
  | { kind: "uncertain" }
  | { kind: "denied" }
  | { kind: "error"; code: string; message?: string };

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function errorFromBody(body: unknown): { code: string; message?: string } {
  if (!body || typeof body !== "object") return { code: "failed" };
  const record = body as Record<string, unknown>;
  return {
    code: typeof record.error === "string" ? record.error : "failed",
    message: typeof record.message === "string" ? record.message : undefined,
  };
}

function localizedError(code: string, en: boolean, serverMessage?: string): string {
  if (serverMessage) return serverMessage;
  switch (code) {
    case "reason_required":
      return en ? "Enter a reason." : "أدخل السبب.";
    case "invalid_reason":
      return en ? "Enter a reason of up to 500 characters." : "أدخل سببًا لا يزيد عن 500 حرف.";
    case "invalid_transition":
      return en ? "This action is no longer available." : "هذا الإجراء لم يعد متاحًا.";
    case "stale_revision":
      return en
        ? "Review the latest changes before retrying."
        : "راجع آخر التغييرات قبل إعادة المحاولة.";
    case "not_found":
      return en ? "Restaurant record could not be found." : "تعذّر العثور على سجل المطعم.";
    case "retry":
      return en ? "Refresh and try again." : "حدّث الصفحة وحاول مجددًا.";
    default:
      return en ? "Check the submitted details." : "تحقق من التفاصيل المرسلة.";
  }
}

function successText(action: VisibilityAction, en: boolean): string {
  switch (action) {
    case "publish":
      return en ? "Restaurant published." : "تم نشر المطعم.";
    case "unpublish":
      return en ? "Restaurant unpublished." : "تم إلغاء نشر المطعم.";
    case "suspend":
      return en ? "Restaurant suspended." : "تم إيقاف المطعم.";
    case "restore":
      return en ? "Restaurant restored." : "تمت استعادة المطعم.";
  }
}

function dialogCopy(action: VisibilityAction, published: boolean, en: boolean) {
  switch (action) {
    case "publish":
      return {
        title: en ? "Publish restaurant" : "نشر المطعم",
        description: en
          ? "This makes the approved version visible in customer discovery, direct links, and ordering eligibility."
          : "سيجعل هذا الإجراء النسخة المعتمدة مرئية للعملاء في البحث والروابط المباشرة وأهلية الطلبات.",
        confirmLabel: en ? "Confirm publish" : "تأكيد النشر",
        variant: "primary" as const,
        role: "dialog" as const,
      };
    case "unpublish":
      return {
        title: en ? "Unpublish restaurant" : "إلغاء نشر المطعم",
        description: en
          ? "Customers will immediately lose access in discovery, direct links, and ordering eligibility. Approval state is preserved."
          : "سيختفي المطعم فورًا من البحث والروابط المباشرة وأهلية الطلبات مع الاحتفاظ بحالة الاعتماد.",
        confirmLabel: en ? "Confirm unpublish" : "تأكيد إلغاء النشر",
        variant: "destructive" as const,
        role: "alertdialog" as const,
      };
    case "suspend":
      return {
        title: en ? "Suspend restaurant" : "إيقاف المطعم",
        description: en
          ? "Customers will immediately be blocked from discovery, direct links, and ordering eligibility while operators keep access."
          : "سيُحجب المطعم فورًا عن العملاء في البحث والروابط المباشرة وأهلية الطلبات مع احتفاظ المشغّلين بالوصول.",
        confirmLabel: en ? "Confirm suspend" : "تأكيد الإيقاف",
        variant: "destructive" as const,
        role: "alertdialog" as const,
      };
    case "restore":
      return {
        title: en ? "Restore restaurant" : "استعادة المطعم",
        description: published
          ? en
            ? "Restoring clears the suspension and makes the last published version visible to customers again."
            : "ستؤدي الاستعادة إلى رفع الإيقاف وإظهار آخر نسخة منشورة للعملاء مجددًا."
          : en
            ? "Restoring clears the suspension. The listing will remain private until published."
            : "ستؤدي الاستعادة إلى رفع الإيقاف، وسيبقى المطعم خاصًا حتى يتم نشره.",
        confirmLabel: en ? "Confirm restore" : "تأكيد الاستعادة",
        variant: "primary" as const,
        role: "dialog" as const,
      };
  }
}

async function fetchCsrfToken(): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/v1/auth/csrf", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new RequestError(0, "csrf_unavailable");
  }
  if (!response.ok) {
    throw new RequestError(response.status, "csrf_failed");
  }
  const payload = (await response.json().catch(() => null)) as { csrfToken?: unknown } | null;
  if (!payload || typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new RequestError(500, "csrf_failed");
  }
  return payload.csrfToken;
}

export function VisibilityActions({
  detail,
  onRefresh,
}: {
  detail: StaffRestaurantDetail;
  onRefresh: () => void;
}) {
  const { en, session } = useAdminShell();
  const baseId = useId();
  const detailVersion = `${detail.id}:${detail.revision}`;

  const [reasonDraft, setReasonDraft] = useState<{
    version: string;
    values: Record<ReasonAction, string>;
  }>({
    version: detailVersion,
    values: { unpublish: "", suspend: "", restore: "" },
  });
  const [reasonError, setReasonError] = useState<{
    version: string;
    action: ReasonAction;
    message: string;
  } | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [pendingAction, setPendingAction] = useState<VisibilityAction | null>(null);
  const [busy, setBusy] = useState(false);

  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const triggerRefs = useRef<Record<VisibilityAction, HTMLButtonElement | null>>({
    publish: null,
    unpublish: null,
    suspend: null,
    restore: null,
  });

  const reasons =
    reasonDraft.version === detailVersion
      ? reasonDraft.values
      : { unpublish: "", suspend: "", restore: "" };
  const activeReasonError = reasonError?.version === detailVersion ? reasonError : null;

  function updateReason(action: ReasonAction, value: string) {
    setReasonDraft({
      version: detailVersion,
      values: { ...reasons, [action]: value },
    });
    if (activeReasonError?.action === action) setReasonError(null);
  }

  function requestConfirmation(action: VisibilityAction) {
    if (busy) return;
    if (action !== "publish") {
      const trimmed = reasons[action].trim();
      if (!trimmed) {
        setReasonError({
          version: detailVersion,
          action,
          message: en ? "Enter a reason." : "أدخل السبب.",
        });
        return;
      }
      if (trimmed.length > 500) {
        setReasonError({
          version: detailVersion,
          action,
          message: en
            ? "Enter a reason of up to 500 characters."
            : "أدخل سببًا لا يزيد عن 500 حرف.",
        });
        return;
      }
    }
    setReasonError(null);
    setBanner(null);
    lastTriggerRef.current = triggerRefs.current[action];
    setPendingAction(action);
  }

  async function submitConfirmed() {
    if (!pendingAction || busy) return;
    const action = pendingAction;
    const grantId = session.grant_id;
    if (typeof grantId !== "number") {
      setPendingAction(null);
      setBanner({ kind: "denied" });
      return;
    }

    setBusy(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const body =
        action === "publish"
          ? {
              grant_id: grantId,
              restaurant_id: detail.id,
              revision: detail.revision,
              action: "publish" as const,
            }
          : {
              grant_id: grantId,
              restaurant_id: detail.id,
              revision: detail.revision,
              action,
              reason: reasons[action].trim(),
            };

      const { error, response } = await client.POST("/staff/restaurants/visibility", {
        params: {
          header: {
            "X-Identity-ID": session.id,
            "X-CSRFToken": csrfToken,
          },
        },
        body,
      });

      if (response.status === 401) {
        clearDevice();
        window.location.replace(
          `/sign-in?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
        );
        return;
      }

      if (!response.ok) {
        const parsed = errorFromBody(error);
        if (response.status >= 500) {
          setPendingAction(null);
          setBanner({ kind: "uncertain" });
          return;
        }
        if (response.status === 403) {
          setPendingAction(null);
          setBanner({ kind: "denied" });
          return;
        }
        if (response.status === 409) {
          setPendingAction(null);
          setBanner({ kind: "conflict", code: parsed.code });
          return;
        }
        if (
          action !== "publish" &&
          (parsed.code === "reason_required" || parsed.code === "invalid_reason")
        ) {
          setPendingAction(null);
          setReasonError({
            version: detailVersion,
            action,
            message: localizedError(parsed.code, en, parsed.message),
          });
          return;
        }
        setPendingAction(null);
        setBanner({ kind: "error", code: parsed.code, message: parsed.message });
        return;
      }

      setPendingAction(null);
      setReasonDraft({
        version: detailVersion,
        values: { unpublish: "", suspend: "", restore: "" },
      });
      setBanner({ kind: "success", action });
      onRefresh();
    } catch (error) {
      setPendingAction(null);
      if (error instanceof RequestError) {
        if (error.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
          );
          return;
        }
        if (error.status === 403) {
          setBanner({ kind: "denied" });
          return;
        }
        if (error.status === 0 || error.status >= 500) {
          setBanner({ kind: "uncertain" });
          return;
        }
        setBanner({ kind: "error", code: error.message });
        return;
      }
      setBanner({ kind: "uncertain" });
    } finally {
      setBusy(false);
    }
  }

  const canPublish = detail.pending_publication && !detail.suspended;
  const canUnpublish = detail.published;
  const canRestore = detail.suspended;
  const canSuspend = !detail.suspended;
  const activeDialog = pendingAction ? dialogCopy(pendingAction, detail.published, en) : null;

  return (
    <section className={baseStyles.surfaceCard}>
      <div className={baseStyles.cardHeader}>
        <h2 className={baseStyles.cardTitle}>
          {en ? "Publication and suspension" : "النشر والإيقاف"}
        </h2>
        <p className={baseStyles.cardDescription}>
          {en
            ? "Changes immediately affect customer discovery, direct links, and ordering eligibility."
            : "تؤثر التغييرات فورًا على ظهور المطعم للعملاء والروابط المباشرة وأهلية الطلبات."}
        </p>
      </div>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success" role="status">
          {successText(banner.action, en)}
        </NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={
            banner.code === "invalid_transition"
              ? en
                ? "Action no longer available"
                : "هذا الإجراء لم يعد متاحًا"
              : en
                ? "Restaurant changed elsewhere"
                : "تغيّرت بيانات المطعم في جلسة أخرى"
          }
          description={localizedError(banner.code, en)}
          actionLabel={en ? "Refresh status" : "تحديث الحالة"}
          busy={busy}
          onAction={() => {
            setBanner(null);
            onRefresh();
          }}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Outcome could not be confirmed" : "تعذّر تأكيد نتيجة العملية"}
          action={
            <Button
              variant="outline"
              size="md"
              width="content"
              type="button"
              disabled={busy}
              onClick={() => {
                setBanner(null);
                onRefresh();
              }}
            >
              {en ? "Recheck status" : "إعادة التحقق"}
            </Button>
          }
        >
          {en
            ? "Do not retry automatically. Refresh and check current visibility before sending another change."
            : "لا تُعد المحاولة تلقائيًا. حدّث الصفحة وتحقق من حالة الظهور الحالية قبل إرسال تغيير آخر."}
        </NoticeBanner>
      )}
      {banner?.kind === "denied" && (
        <NoticeBanner
          tone="error"
          role="alert"
          title={en ? "Permission required" : "الصلاحية مطلوبة"}
        >
          {en
            ? "Your session is not authorized to change restaurant visibility."
            : "جلستك غير مصرّح لها بتغيير حالة ظهور المطعم."}
        </NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {localizedError(banner.code, en, banner.message)}
        </NoticeBanner>
      )}

      <div className={shellStyles.stack}>
        {canPublish && (
          <div className={shellStyles.compactActions}>
            <Button
              ref={el => {
                triggerRefs.current.publish = el;
              }}
              variant="primary"
              size="md"
              width="content"
              type="button"
              disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
              onClick={() => requestConfirmation("publish")}
            >
              {en ? "Publish" : "نشر"}
            </Button>
          </div>
        )}

        {canUnpublish && (
          <div className={shellStyles.stack}>
            <FormField
              id={`${baseId}-unpublish-reason`}
              label={en ? "Unpublish reason" : "سبب إلغاء النشر"}
              required
              error={activeReasonError?.action === "unpublish" ? activeReasonError.message : undefined}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                  value={reasons.unpublish}
                  onChange={event => updateReason("unpublish", event.target.value)}
                />
              )}
            </FormField>
            <div className={shellStyles.compactActions}>
              <Button
                ref={el => {
                  triggerRefs.current.unpublish = el;
                }}
                variant="destructive"
                size="md"
                width="content"
                type="button"
                disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                onClick={() => requestConfirmation("unpublish")}
              >
                {en ? "Unpublish" : "إلغاء النشر"}
              </Button>
            </div>
          </div>
        )}

        {canRestore && (
          <div className={shellStyles.stack}>
            <p className={baseStyles.cardDescription}>
              {detail.published
                ? en
                  ? "Restoring will make the last publication visible again."
                  : "عند الاستعادة ستظهر النسخة المنشورة مجددًا."
                : en
                  ? "The listing will remain private after restoration."
                  : "سيبقى المطعم خاصًا بعد الاستعادة."}
            </p>
            <FormField
              id={`${baseId}-restore-reason`}
              label={en ? "Restoration reason" : "سبب الاستعادة"}
              required
              error={activeReasonError?.action === "restore" ? activeReasonError.message : undefined}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                  value={reasons.restore}
                  onChange={event => updateReason("restore", event.target.value)}
                />
              )}
            </FormField>
            <div className={shellStyles.compactActions}>
              <Button
                ref={el => {
                  triggerRefs.current.restore = el;
                }}
                variant="primary"
                size="md"
                width="content"
                type="button"
                disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                onClick={() => requestConfirmation("restore")}
              >
                {en ? "Restore" : "استعادة"}
              </Button>
            </div>
          </div>
        )}

        {canSuspend && (
          <div className={shellStyles.stack}>
            <FormField
              id={`${baseId}-suspend-reason`}
              label={en ? "Suspension reason" : "سبب الإيقاف"}
              required
              error={activeReasonError?.action === "suspend" ? activeReasonError.message : undefined}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                  value={reasons.suspend}
                  onChange={event => updateReason("suspend", event.target.value)}
                />
              )}
            </FormField>
            <div className={shellStyles.compactActions}>
              <Button
                ref={el => {
                  triggerRefs.current.suspend = el;
                }}
                variant="destructive"
                size="md"
                width="content"
                type="button"
                disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                onClick={() => requestConfirmation("suspend")}
              >
                {en ? "Suspend" : "إيقاف"}
              </Button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction && activeDialog)}
        title={activeDialog?.title ?? ""}
        description={activeDialog?.description ?? ""}
        confirmLabel={activeDialog?.confirmLabel ?? (en ? "Confirm" : "تأكيد")}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق الحوار"}
        variant={activeDialog?.variant ?? "primary"}
        role={activeDialog?.role ?? "dialog"}
        busy={busy}
        returnFocusRef={lastTriggerRef}
        onConfirm={() => void submitConfirmed()}
        onClose={() => {
          if (!busy) setPendingAction(null);
        }}
      />
    </section>
  );
}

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
import { dashboardPathFromLocation } from "./paths";
import baseStyles from "./dashboard.module.css";
import shellStyles from "./shell-views.module.css";

type ReviewAction = "submit" | "return" | "approve";
type ReasonAction = Exclude<ReviewAction, "submit">;

type BannerState =
  | { kind: "success"; action: ReviewAction }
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
    case "incomplete_profile":
      return en
        ? "Complete both languages, phone and email."
        : "أكمل اللغتين والهاتف والبريد الإلكتروني.";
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

function successText(action: ReviewAction, en: boolean): string {
  switch (action) {
    case "submit":
      return en ? "Application submitted for review." : "تم إرسال الطلب للمراجعة.";
    case "return":
      return en ? "Application returned for changes." : "تمت إعادة الطلب للتعديل.";
    case "approve":
      return en
        ? "Application approved. Publication remains a separate step."
        : "تم اعتماد الطلب. يبقى النشر خطوة منفصلة.";
  }
}

function dialogCopy(action: ReviewAction, en: boolean) {
  switch (action) {
    case "submit":
      return {
        title: en ? "Submit saved draft" : "إرسال المسودة المحفوظة",
        description: en
          ? "Submitting locks the profile draft until a reviewer returns or approves it."
          : "سيؤدي الإرسال إلى قفل مسودة الملف حتى يعيدها المراجع أو يعتمدها.",
        confirmLabel: en ? "Confirm submit" : "تأكيد الإرسال",
        variant: "primary" as const,
        role: "dialog" as const,
      };
    case "return":
      return {
        title: en ? "Return for changes" : "إعادة للتعديل",
        description: en
          ? "The owner will see your reason and can update and resubmit the profile draft."
          : "سيرى المالك سبب الإعادة ويمكنه تعديل مسودة الملف وإعادة إرسالها.",
        confirmLabel: en ? "Confirm return" : "تأكيد الإعادة",
        variant: "destructive" as const,
        role: "alertdialog" as const,
      };
    case "approve":
      return {
        title: en ? "Approve application" : "اعتماد الطلب",
        description: en
          ? "Approval records your decision and marks the listing pending publication. Customers will not see changes until published separately."
          : "يسجل الاعتماد قرارك ويجعل المطعم بانتظار النشر. لن يرى العملاء التغييرات حتى يتم نشرها بشكل منفصل.",
        confirmLabel: en ? "Confirm approve" : "تأكيد الاعتماد",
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

function redirectUnauthorized() {
  clearDevice();
  const returnTo = dashboardPathFromLocation(
    window.location.pathname,
    window.location.search,
    "/admin",
  );
  window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
}

export function ReviewActions({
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
    values: { return: "", approve: "" },
  });
  const [reasonError, setReasonError] = useState<{
    version: string;
    action: ReasonAction;
    message: string;
  } | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [pendingAction, setPendingAction] = useState<ReviewAction | null>(null);
  const [busy, setBusy] = useState(false);

  const inFlightRef = useRef(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const triggerRefs = useRef<Record<ReviewAction, HTMLButtonElement | null>>({
    submit: null,
    return: null,
    approve: null,
  });

  const reasons =
    reasonDraft.version === detailVersion ? reasonDraft.values : { return: "", approve: "" };
  const activeReasonError = reasonError?.version === detailVersion ? reasonError : null;

  function updateReason(action: ReasonAction, value: string) {
    setReasonDraft({
      version: detailVersion,
      values: { ...reasons, [action]: value },
    });
    if (activeReasonError?.action === action) setReasonError(null);
  }

  function requestConfirmation(action: ReviewAction) {
    if (busy || inFlightRef.current) return;
    if (action !== "submit") {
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
    if (!pendingAction || busy || inFlightRef.current) return;
    const action = pendingAction;
    const grantId = session.grant_id;
    if (typeof grantId !== "number") {
      setPendingAction(null);
      setBanner({ kind: "denied" });
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const body =
        action === "submit"
          ? {
              grant_id: grantId,
              restaurant_id: detail.id,
              revision: detail.revision,
              action: "submit" as const,
            }
          : {
              grant_id: grantId,
              restaurant_id: detail.id,
              revision: detail.revision,
              action,
              reason: reasons[action].trim(),
            };

      const { error, response } = await client.POST("/staff/restaurants/review", {
        params: {
          header: {
            "X-Identity-ID": session.id,
            "X-CSRFToken": csrfToken,
          },
        },
        body,
      });

      if (response.status === 401) {
        redirectUnauthorized();
        return;
      }

      if (!response.ok) {
        const parsed = errorFromBody(error);
        setPendingAction(null);
        if (response.status >= 500) {
          setBanner({ kind: "uncertain" });
          return;
        }
        if (response.status === 403) {
          setBanner({ kind: "denied" });
          return;
        }
        if (response.status === 409) {
          setBanner({ kind: "conflict", code: parsed.code });
          return;
        }
        if (
          action !== "submit" &&
          (parsed.code === "reason_required" || parsed.code === "invalid_reason")
        ) {
          setReasonError({
            version: detailVersion,
            action,
            message: localizedError(parsed.code, en, parsed.message),
          });
          return;
        }
        setBanner({ kind: "error", code: parsed.code, message: parsed.message });
        return;
      }

      setPendingAction(null);
      setReasonDraft({
        version: detailVersion,
        values: { return: "", approve: "" },
      });
      setBanner({ kind: "success", action });
      onRefresh();
    } catch (error) {
      setPendingAction(null);
      if (error instanceof RequestError) {
        if (error.status === 401) {
          redirectUnauthorized();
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
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  const canSubmit = detail.state === "draft" || detail.state === "returned";
  const canDecide = detail.state === "submitted";
  const activeDialog = pendingAction ? dialogCopy(pendingAction, en) : null;

  return (
    <section className={baseStyles.surfaceCard}>
      <div className={baseStyles.cardHeader}>
        <h2 className={baseStyles.cardTitle}>
          {en ? "Application review" : "مراجعة الطلب"}
        </h2>
        <p className={baseStyles.cardDescription}>
          {canDecide
            ? en
              ? "Return the application with feedback or approve it. Publication stays controlled separately."
              : "أعد الطلب مع ملاحظات أو اعتمده. يبقى النشر خاضعًا لتحكم منفصل."
            : canSubmit
              ? en
                ? "Submit the saved profile draft once both languages, phone, and email are complete."
                : "أرسل مسودة الملف المحفوظة بعد اكتمال اللغتين والهاتف والبريد الإلكتروني."
              : detail.pending_publication && !detail.published
                ? en
                  ? "This application is approved and remains private until published."
                  : "تم اعتماد هذا الطلب ويبقى خاصًا حتى يتم نشره."
                : en
                  ? "This application is approved. Editing and saving the draft starts a new review cycle."
                  : "تم اعتماد هذا الطلب. يبدأ تعديل المسودة وحفظها دورة مراجعة جديدة."}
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
                ? "Application changed elsewhere"
                : "تغيّر الطلب في جلسة أخرى"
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
            ? "Do not retry automatically. Refresh and check the latest review status before sending another decision."
            : "لا تُعد المحاولة تلقائيًا. حدّث الصفحة وتحقق من أحدث حالة مراجعة قبل إرسال قرار آخر."}
        </NoticeBanner>
      )}
      {banner?.kind === "denied" && (
        <NoticeBanner
          tone="error"
          role="alert"
          title={en ? "Permission required" : "الصلاحية مطلوبة"}
        >
          {en
            ? "Your session is not authorized to review restaurant applications."
            : "جلستك غير مصرّح لها بمراجعة طلبات المطاعم."}
        </NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {localizedError(banner.code, en, banner.message)}
        </NoticeBanner>
      )}

      {canSubmit && (
        <div className={shellStyles.compactActions}>
          <Button
            ref={el => {
              triggerRefs.current.submit = el;
            }}
            variant="secondary"
            size="md"
            width="content"
            type="button"
            disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
            onClick={() => requestConfirmation("submit")}
          >
            {en ? "Submit saved draft" : "إرسال المسودة المحفوظة"}
          </Button>
        </div>
      )}

      {canDecide && (
        <div className={shellStyles.stack}>
          <div className={shellStyles.stack}>
            <FormField
              id={`${baseId}-return-reason`}
              label={en ? "Return reason" : "سبب الإعادة"}
              required
              error={activeReasonError?.action === "return" ? activeReasonError.message : undefined}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                  value={reasons.return}
                  onChange={event => updateReason("return", event.target.value)}
                />
              )}
            </FormField>
            <div className={shellStyles.compactActions}>
              <Button
                ref={el => {
                  triggerRefs.current.return = el;
                }}
                variant="destructive"
                size="md"
                width="content"
                type="button"
                disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                onClick={() => requestConfirmation("return")}
              >
                {en ? "Return for changes" : "إعادة للتعديل"}
              </Button>
            </div>
          </div>

          <div className={shellStyles.stack}>
            <FormField
              id={`${baseId}-approve-reason`}
              label={en ? "Approval reason" : "سبب الاعتماد"}
              required
              error={activeReasonError?.action === "approve" ? activeReasonError.message : undefined}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="auto"
                  maxLength={500}
                  disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                  value={reasons.approve}
                  onChange={event => updateReason("approve", event.target.value)}
                />
              )}
            </FormField>
            <div className={shellStyles.compactActions}>
              <Button
                ref={el => {
                  triggerRefs.current.approve = el;
                }}
                variant="primary"
                size="md"
                width="content"
                type="button"
                disabled={busy || banner?.kind === "uncertain" || banner?.kind === "conflict"}
                onClick={() => requestConfirmation("approve")}
              >
                {en ? "Approve" : "اعتماد"}
              </Button>
            </div>
          </div>
        </div>
      )}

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

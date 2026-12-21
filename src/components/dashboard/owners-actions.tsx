"use client";

import createClient from "openapi-fetch";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import type { paths } from "@/lib/api.generated";
import { useAdminShell } from "./admin-shell";
import type { StaffRestaurantDetail, StaffRestaurantOwner } from "./api";
import { LtrValue, StatusBadge } from "./detail";
import { ConfirmDialog } from "./dialog";
import { ConflictBanner, NoticeBanner } from "./feedback";
import { FormCard, FormField } from "./form";
import { dashboardPathFromLocation } from "./paths";
import baseStyles from "./dashboard.module.css";
import styles from "./shell-views.module.css";

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

type OwnersRequest =
  paths["/staff/restaurants/owners"]["post"]["requestBody"]["content"]["application/json"];

type BannerState =
  | { kind: "success"; text: string }
  | { kind: "error"; text: string }
  | { kind: "conflict"; title: string; text: string; actionLabel: string };

function serverMessage(error: RequestError, fallback: string): string {
  const message = error.data?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
}

function emailFieldError(error: RequestError): string | undefined {
  const fieldErrors = error.data?.field_errors;
  if (fieldErrors && typeof fieldErrors === "object" && "email" in fieldErrors) {
    const value = (fieldErrors as Record<string, unknown>).email;
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new RequestError(response.status, "csrf_failed");
  }
  const payload = (await response.json().catch(() => null)) as { csrfToken?: unknown } | null;
  if (!payload || typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new RequestError(500, "csrf_failed");
  }
  return payload.csrfToken;
}

export function OwnerActions({
  detail,
  onRefresh,
}: {
  detail: StaffRestaurantDetail;
  onRefresh: () => void;
}) {
  const { en, session } = useAdminShell();
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [pendingRemoval, setPendingRemoval] = useState<StaffRestaurantOwner | null>(null);
  const [busyAction, setBusyAction] = useState<"invite" | "remove" | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const inFlightRef = useRef(false);

  const canMutate = session.grant_id !== null && banner?.kind !== "conflict";
  const ownerCount = detail.owners.length;

  function redirectUnauthorized() {
    clearDevice();
    const returnTo = dashboardPathFromLocation(
      window.location.pathname,
      window.location.search,
      "/admin",
    );
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  }

  async function submitOwnerAction(
    mode: "invite" | "remove",
    body: OwnersRequest,
  ): Promise<boolean> {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setBusyAction(mode);
    setBanner(null);
    if (mode === "invite") setEmailError(undefined);

    try {
      const csrfToken = await fetchCsrfToken();
      const { error, response } = await client.POST("/staff/restaurants/owners", {
        params: { header: {
          "X-Identity-ID": session.id,
          "X-CSRFToken": csrfToken,
        } },
        body,
      });

      if (!response.ok) {
        const data =
          error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : undefined;
        const code =
          data && typeof data.error === "string" ? data.error : "failed";
        throw new RequestError(response.status, code, data);
      }

      return true;
    } catch (err) {
      if (err instanceof RequestError) {
        if (err.status === 401) {
          redirectUnauthorized();
          return false;
        }
        if (err.status === 403) {
          setPendingRemoval(null);
          setBanner({
            kind: "error",
            text: en
              ? "You do not have permission to manage ownership for this restaurant."
              : "لا تملك صلاحية إدارة ملكية هذا المطعم.",
          });
          return false;
        }
        if (err.status === 400) {
          const fallback =
            mode === "invite"
              ? en
                ? "Check the email address."
                : "تحقق من البريد الإلكتروني."
              : en
                ? "Check the submitted details."
                : "تحقق من التفاصيل المرسلة.";
          const text = serverMessage(err, fallback);
          if (mode === "invite") {
            setEmailError(emailFieldError(err) ?? text);
          } else {
            setPendingRemoval(null);
            setBanner({ kind: "error", text });
          }
          return false;
        }
        if (err.status === 404) {
          setPendingRemoval(null);
          setBanner({
            kind: "error",
            text: en
              ? "This restaurant record could not be found."
              : "تعذّر العثور على سجل هذا المطعم.",
          });
          return false;
        }
        if (err.status === 409) {
          setPendingRemoval(null);
          const fallback =
            err.message === "already_member"
              ? en
                ? "This person is already an owner."
                : "هذا الشخص مالك بالفعل."
              : err.message === "last_owner"
                ? en
                  ? "Another owner must join first."
                  : "يجب أن ينضم مالك آخر أولًا."
                : en
                  ? "Review the latest changes before retrying."
                  : "راجع آخر التغييرات قبل إعادة المحاولة.";
          setBanner({
            kind: "conflict",
            title:
              err.message === "already_member"
                ? en
                  ? "Already an owner"
                  : "مالك بالفعل"
                : err.message === "last_owner"
                  ? en
                    ? "Last active owner"
                    : "آخر مالك نشط"
                  : en
                    ? "Owners list changed"
                    : "تغيّرت قائمة الملاك",
            text: serverMessage(err, fallback),
            actionLabel: en ? "Reload owners" : "تحديث الملاك",
          });
          return false;
        }
        if (err.status === 503 && err.message === "delivery_failed") {
          setBanner({
            kind: "error",
            text: serverMessage(
              err,
              en ? "Invitation could not be delivered." : "تعذّر إرسال الدعوة.",
            ),
          });
          return false;
        }
      }

      // Uncertain write outcome (network failure, timeout, or unexpected 5xx): never auto-retry.
      setPendingRemoval(null);
      setBanner({
        kind: "conflict",
        title:
          mode === "invite"
            ? en
              ? "Invitation outcome is uncertain"
              : "نتيجة الدعوة غير مؤكدة"
            : en
              ? "Removal outcome is uncertain"
              : "نتيجة الإزالة غير مؤكدة",
        text: en
          ? "Check the latest owner list before retrying."
          : "تحقق من أحدث قائمة ملاك قبل إعادة المحاولة.",
        actionLabel: en ? "Check latest owners" : "التحقق من أحدث الملاك",
      });
      return false;
    } finally {
      inFlightRef.current = false;
      setBusyAction(null);
    }
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canMutate || session.grant_id === null) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError(en ? "Enter an email address." : "أدخل بريدًا إلكترونيًا.");
      return;
    }
    const ok = await submitOwnerAction("invite", {
      grant_id: session.grant_id,
      restaurant_id: detail.id,
      action: "invite_owner",
      email: trimmed,
    });
    if (ok) {
      setEmail("");
      setBanner({
        kind: "success",
        text: en ? "Invitation sent." : "أُرسلت الدعوة.",
      });
      onRefresh();
    }
  }

  async function handleConfirmRemove() {
    if (!pendingRemoval || !canMutate || session.grant_id === null) return;
    const target = pendingRemoval;
    const ok = await submitOwnerAction("remove", {
      grant_id: session.grant_id,
      restaurant_id: detail.id,
      action: "remove_owner",
      member_id: target.id,
      member_revision: target.revision,
    });
    if (ok) {
      setPendingRemoval(null);
      setBanner({
        kind: "success",
        text: en ? "Owner access revoked." : "أُلغي وصول المالك.",
      });
      onRefresh();
    }
  }

  const notice =
    banner?.kind === "success" ? (
      <NoticeBanner tone="success">{banner.text}</NoticeBanner>
    ) : banner?.kind === "error" ? (
      <NoticeBanner tone="error">{banner.text}</NoticeBanner>
    ) : banner?.kind === "conflict" ? (
      <ConflictBanner
        title={banner.title}
        description={banner.text}
        actionLabel={banner.actionLabel}
        onAction={() => {
          setBanner(null);
          onRefresh();
        }}
      />
    ) : undefined;

  return (
    <div className={styles.stack}>
      <section className={baseStyles.surfaceCard}>
        <div className={baseStyles.cardHeader}>
          <h2 className={baseStyles.cardTitle}>
            {en ? "Active owners" : "الملاك النشطون"}
          </h2>
          <p className={baseStyles.cardDescription}>
            {ownerCount === 1
              ? en
                ? "At least one active owner must remain. Invite another owner before removing this one."
                : "يجب أن يبقى مالك نشط واحد على الأقل. ادعُ مالكًا آخر قبل إزالة هذا المالك."
              : en
                ? "Removing an owner immediately revokes their restaurant sessions and pending invitations for this listing."
                : "إزالة المالك تلغي جلساته ودعواته المعلّقة لهذا المطعم فورًا."}
          </p>
        </div>
        {ownerCount > 0 ? (
          <ul className={styles.detailList}>
            {detail.owners.map(owner => (
              <li key={owner.id} className={styles.detailListItem}>
                <div className={styles.badgeRow}>
                  <LtrValue>{owner.email}</LtrValue>
                  <StatusBadge tone="neutral">
                    <LtrValue mono>{`rev ${owner.revision}`}</LtrValue>
                  </StatusBadge>
                </div>
                {ownerCount > 1 && (
                  <Button
                    variant="destructive"
                    size="md"
                    width="content"
                    type="button"
                    disabled={busyAction !== null || !canMutate}
                    onClick={() => {
                      setBanner(null);
                      setPendingRemoval(owner);
                    }}
                  >
                    {en ? "Remove owner" : "إزالة المالك"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className={baseStyles.cardDescription}>
            {en ? "No active owner assigned yet." : "لا يوجد مالك نشط بعد."}
          </p>
        )}
      </section>

      <FormCard
        title={en ? "Invite owner" : "دعوة مالك"}
        description={
          en
            ? "Send a 24-hour invitation link to grant or upgrade restaurant ownership."
            : "أرسل رابط دعوة صالحًا لمدة 24 ساعة لمنح أو ترقية ملكية المطعم."
        }
        notice={notice}
        busy={busyAction !== null || !canMutate}
        onSubmit={handleInvite}
        actions={
          <Button
            variant="primary"
            size="md"
            width="content"
            type="submit"
            loading={busyAction === "invite"}
          >
            {en ? "Invite owner" : "دعوة مالك"}
          </Button>
        }
      >
        <FormField
          id="owner-invite-email"
          label={en ? "Owner email" : "بريد المالك الإلكتروني"}
          error={emailError}
          required
          span="full"
        >
          {controlProps => (
            <input
              {...controlProps}
              type="email"
              dir="ltr"
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={event => {
                setEmail(event.target.value);
                if (emailError) setEmailError(undefined);
              }}
            />
          )}
        </FormField>
      </FormCard>

      <ConfirmDialog
        open={pendingRemoval !== null}
        role="alertdialog"
        variant="destructive"
        title={en ? "Remove owner?" : "إزالة المالك؟"}
        description={
          pendingRemoval
            ? en
              ? `Remove ${pendingRemoval.email} from this restaurant. Their restaurant sessions and pending invitations for this listing will be revoked immediately. Unrelated memberships and audit history remain intact.`
              : `إزالة ${pendingRemoval.email} من هذا المطعم. ستُلغى جلسات المطعم والدعوات المعلّقة لهذا السجل فورًا، مع بقاء العضويات الأخرى وسجل التدقيق دون تغيير.`
            : ""
        }
        confirmLabel={en ? "Remove owner" : "إزالة المالك"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={busyAction === "remove"}
        onConfirm={() => {
          void handleConfirmRemove();
        }}
        onClose={() => {
          if (busyAction === null) setPendingRemoval(null);
        }}
      />
    </div>
  );
}

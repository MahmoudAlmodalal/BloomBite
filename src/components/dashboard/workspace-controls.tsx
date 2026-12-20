"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FormCard, FormField } from "./form";
import { NoticeBanner } from "./feedback";
import {
  enrollDashboardMfa,
  isAbortError,
  RequestError,
  verifyDashboardMfa,
  type DashboardGrant,
  type DashboardSession,
} from "./api";
import styles from "./shell-views.module.css";

const ROLE_LABELS: Record<DashboardGrant["role"], [string, string]> = {
  customer: ["Customer", "عميل"],
  restaurant: ["Restaurant", "مطعم"],
  driver: ["Driver", "سائق"],
  platform: ["Platform", "المنصة"],
};

const MEMBER_ROLE_LABELS: Record<Exclude<DashboardGrant["member_role"], "">, [string, string]> = {
  owner: ["Owner", "مالك"],
  manager: ["Manager", "مدير"],
  kitchen: ["Kitchen", "المطبخ"],
};

export function workspaceGrantLabel(grant: DashboardGrant, en: boolean): string {
  const role = ROLE_LABELS[grant.role][en ? 0 : 1];
  const member = grant.member_role ? MEMBER_ROLE_LABELS[grant.member_role][en ? 0 : 1] : "";
  return [role, grant.restaurant_name, member].filter(Boolean).join(" · ");
}

export function memberRoleText(
  role: DashboardGrant["member_role"],
  en: boolean,
): string | null {
  return role ? MEMBER_ROLE_LABELS[role][en ? 0 : 1] : null;
}

export function WorkspaceSwitcher({
  session,
  activeGrantId,
  en,
  busy,
  onSelect,
  accountHref,
}: {
  session: DashboardSession;
  activeGrantId: number | null;
  en: boolean;
  busy: boolean;
  onSelect: (grantId: number) => void;
  accountHref: string;
}) {
  const selectId = useId();
  const defaultId =
    activeGrantId !== null ? String(activeGrantId) : String(session.grants[0]?.id ?? "");
  const [selection, setSelection] = useState<{ forGrant: number | null; value: string } | null>(
    null,
  );
  const selectedId =
    selection && selection.forGrant === activeGrantId ? selection.value : defaultId;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numericId = Number(selectedId);
    if (!Number.isInteger(numericId) || numericId <= 0) return;
    if (numericId === activeGrantId) return;
    onSelect(numericId);
  }

  return (
    <section
      className={styles.switcherBar}
      aria-label={en ? "Workspace switcher" : "تبديل مساحة العمل"}
    >
      {session.grants.length > 1 ? (
        <form className={styles.switcherForm} onSubmit={handleSubmit}>
          <div className={styles.switcherField}>
            <label className={styles.switcherLabel} htmlFor={selectId}>
              {en ? "Active workspace" : "مساحة العمل النشطة"}
            </label>
            <select
              id={selectId}
              className={styles.switcherSelect}
              value={selectedId}
              disabled={busy}
              onChange={event =>
                setSelection({ forGrant: activeGrantId, value: event.target.value })
              }
            >
              {session.grants.map(grant => (
                <option key={grant.id} value={String(grant.id)}>
                  {workspaceGrantLabel(grant, en)}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="submit"
            variant="secondary"
            size="md"
            loading={busy}
            disabled={busy || !selectedId || Number(selectedId) === activeGrantId}
          >
            {en ? "Switch workspace" : "تبديل مساحة العمل"}
          </Button>
        </form>
      ) : (
        <div className={styles.switcherMeta}>
          <span className={styles.switcherLabel}>
            {en ? "Active workspace" : "مساحة العمل النشطة"}
          </span>
        </div>
      )}
      <div className={styles.switcherMeta}>
        <a className={styles.utilityLink} href={accountHref}>
          {en ? "Account" : "حسابي"}
        </a>
      </div>
    </section>
  );
}

export function PlatformMfaCard({
  userId,
  en,
  onVerified,
  onUnauthorized,
  onCancel,
  cancelLabel,
}: {
  userId: number;
  en: boolean;
  onVerified: (signal: AbortSignal) => Promise<void>;
  onUnauthorized?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const codeInputId = useId();
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  async function handleEnroll() {
    setBusy(true);
    setError(null);
    setFieldError(undefined);
    const controller = new AbortController();
    try {
      const result = await enrollDashboardMfa(userId, controller.signal);
      setSecret(result.secret);
    } catch (err) {
      if (isAbortError(err)) return;
      if (err instanceof RequestError && err.status === 409) {
        setError(
          en
            ? "An authenticator is already enrolled. Enter your current 6-digit code."
            : "تم إعداد تطبيق المصادقة مسبقًا. أدخل الرمز الحالي المكوّن من 6 أرقام.",
        );
      } else {
        setError(
          en
            ? "Could not start authenticator setup. Please try again."
            : "تعذّر بدء إعداد تطبيق المصادقة. يرجى المحاولة مجددًا.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setFieldError(en ? "Enter the authenticator code." : "أدخل رمز المصادقة.");
      return;
    }
    setBusy(true);
    setError(null);
    setFieldError(undefined);
    const controller = new AbortController();
    try {
      await verifyDashboardMfa(trimmed, userId, controller.signal);
      setSecret("");
      setCode("");
    } catch (err) {
      if (isAbortError(err)) return;
      if (err instanceof RequestError && err.status === 401 && onUnauthorized) {
        onUnauthorized();
        return;
      }
      if (err instanceof RequestError && err.status === 429) {
        setError(
          en
            ? "Too many attempts. Wait a few minutes before retrying."
            : "محاولات كثيرة جدًا. انتظر بضع دقائق قبل إعادة المحاولة.",
        );
      } else if (err instanceof RequestError && err.data?.error === "enrollment_required") {
        setError(
          en
            ? "Set up an authenticator app first."
            : "قم بإعداد تطبيق المصادقة أولًا.",
        );
      } else {
        setError(
          en
            ? "Invalid authenticator code. Check your app and try again."
            : "رمز المصادقة غير صالح. تحقق من التطبيق وحاول مجددًا.",
        );
      }
      setBusy(false);
      return;
    }

    try {
      await onVerified(controller.signal);
    } catch (err) {
      if (isAbortError(err)) return;
      if (err instanceof RequestError && err.status === 401 && onUnauthorized) {
        onUnauthorized();
        return;
      }
      setError(
        en
          ? "Verification succeeded, but switching to the platform workspace failed. Please try again."
          : "تم التحقق من الرمز، لكن تعذّر التبديل إلى مساحة عمل المنصة. يرجى المحاولة مجددًا.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormCard
      title={en ? "Platform MFA verification" : "التحقق بخطوتين للمنصة"}
      description={
        en
          ? "Platform tools require a verified authenticator code before opening this workspace."
          : "تتطلب أدوات المنصة التحقق من رمز المصادقة قبل فتح مساحة العمل."
      }
      busy={busy}
      noValidate
      onSubmit={event => {
        void handleVerify(event);
      }}
      actions={
        <>
          <Button type="submit" variant="primary" size="md" loading={busy}>
            {en ? "Verify and enter" : "تحقق وادخل"}
          </Button>
          {onCancel && (
            <Button type="button" variant="secondary" size="md" disabled={busy} onClick={onCancel}>
              {cancelLabel ?? (en ? "Cancel" : "إلغاء")}
            </Button>
          )}
        </>
      }
    >
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}
      {secret ? (
        <div className={styles.mfaKeyBox}>
          <span>
            {en ? "Add this key to your authenticator app" : "أضف هذا المفتاح إلى تطبيق المصادقة"}
          </span>
          <code className={styles.mfaKeyCode} dir="ltr">
            {secret}
          </code>
        </div>
      ) : (
        <div>
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={busy}
            onClick={() => {
              void handleEnroll();
            }}
          >
            {en ? "Set up authenticator" : "إعداد تطبيق المصادقة"}
          </Button>
        </div>
      )}
      <FormField
        id={codeInputId}
        label={en ? "Authenticator code" : "رمز المصادقة"}
        required
        error={fieldError}
        hint={
          en
            ? "Enter the 6-digit code from your authenticator app."
            : "أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة."
        }
      >
        {controlProps => (
          <input
            {...controlProps}
            name="code"
            type="text"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={event => setCode(event.target.value)}
            required
          />
        )}
      </FormField>
    </FormCard>
  );
}

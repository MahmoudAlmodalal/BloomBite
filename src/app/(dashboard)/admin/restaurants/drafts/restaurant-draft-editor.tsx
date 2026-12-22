"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import type {
  StaffRestaurantDetail,
  StaffRestaurantState,
} from "@/components/dashboard/api";
import { DetailGrid, LtrValue, StatusBadge, type StatusTone } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FormCard, FormField } from "@/components/dashboard/form";
import { dashboardPathFromLocation } from "@/components/dashboard/paths";
import styles from "@/components/dashboard/shell-views.module.css";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import {
  createRestaurantDraft,
  DraftApiError,
  isAbortError,
  readStaffRestaurant,
  recheckDraftBySlug,
  RequestError,
  saveRestaurantDraft,
  type DraftFieldErrors,
  type DraftFieldName,
  type DraftProfileValues,
} from "./drafts-client";

const VALID_STATES = new Set(["draft", "submitted", "returned", "approved"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATE_TONES: Record<StaffRestaurantState, StatusTone> = {
  draft: "neutral",
  submitted: "info",
  returned: "warning",
  approved: "success",
};

const FIELD_ORDER: readonly DraftFieldName[] = [
  "slug",
  "name_en",
  "name_ar",
  "description_en",
  "description_ar",
  "email",
  "phone",
];

function emptyProfile(): DraftProfileValues {
  return {
    name_en: "",
    name_ar: "",
    description_en: "",
    description_ar: "",
    email: "",
    phone: "",
  };
}

function profileFromDetail(detail: StaffRestaurantDetail): DraftProfileValues {
  return {
    name_en: detail.name_en,
    name_ar: detail.name_ar,
    description_en: detail.description_en,
    description_ar: detail.description_ar,
    email: detail.email,
    phone: detail.phone,
  };
}

function buildQueueContextQuery(searchParams: URLSearchParams): string {
  const sp = new URLSearchParams();
  const state = searchParams.get("state") ?? "";
  const page = searchParams.get("page") ?? "";
  const pageSize = searchParams.get("page_size") ?? "";
  if (VALID_STATES.has(state)) sp.set("state", state);
  if (/^\d+$/.test(page) && Number(page) > 1 && Number(page) <= 10000) sp.set("page", page);
  if (/^\d+$/.test(pageSize) && Number(pageSize) >= 1 && Number(pageSize) <= 50 && pageSize !== "30") {
    sp.set("page_size", pageSize);
  }
  return sp.toString();
}

function buildDraftEditHref(restaurantId: string, queueQuery: string): string {
  const sp = new URLSearchParams(queueQuery);
  sp.set("restaurant_id", restaurantId);
  return `/admin/restaurants/drafts?${sp.toString()}`;
}

function fallbackErrorMessage(code: string, en: boolean): string {
  if (code === "invalid_slug") {
    return en ? "Enter a valid slug." : "أدخل معرّف رابط صالحًا.";
  }
  if (code === "slug_taken") {
    return en ? "This slug is already in use." : "معرّف الرابط مستخدم بالفعل.";
  }
  if (code === "invalid_email") {
    return en ? "Check the email address." : "تحقق من البريد الإلكتروني.";
  }
  if (code === "invalid_phone") {
    return en ? "Check the phone number." : "تحقق من رقم الهاتف.";
  }
  if (code === "stale_revision") {
    return en
      ? "Review the latest changes before retrying."
      : "راجع آخر التغييرات قبل إعادة المحاولة.";
  }
  if (code === "invalid_transition") {
    return en ? "This action is no longer available." : "هذا الإجراء لم يعد متاحًا.";
  }
  return en ? "Check the submitted details." : "تحقق من التفاصيل المرسلة.";
}

function focusFirstInvalid(fieldErrors: DraftFieldErrors, ids: Record<DraftFieldName, string>) {
  for (const field of FIELD_ORDER) {
    if (fieldErrors[field]) {
      const element = document.getElementById(ids[field]);
      if (element instanceof HTMLElement) {
        element.focus();
      }
      return;
    }
  }
}

export function RestaurantDraftEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, en } = useAdminShell();

  const rawRestaurantId = searchParams.get("restaurant_id") ?? "";
  const hasRestaurantId = rawRestaurantId.length > 0;
  const isValidUuid = !hasRestaurantId || UUID_PATTERN.test(rawRestaurantId);
  const canEdit = overview.capabilities.operations;
  const activeGrantId = session.grant_id;
  const scopeKey = `${session.id}:${activeGrantId ?? "none"}`;

  const queueQuery = useMemo(() => buildQueueContextQuery(searchParams), [searchParams]);
  const backHref = queueQuery ? `/admin/restaurants?${queueQuery}` : "/admin/restaurants";
  const currentSanitizedPath = useMemo(
    () =>
      dashboardPathFromLocation(
        "/admin/restaurants/drafts",
        searchParams.toString(),
        "/admin",
      ),
    [searchParams],
  );
  const returnToRef = useRef(currentSanitizedPath);
  useEffect(() => {
    returnToRef.current = currentSanitizedPath;
  }, [currentSanitizedPath]);

  const slugId = useId();
  const nameEnId = useId();
  const nameArId = useId();
  const descEnId = useId();
  const descArId = useId();
  const emailId = useId();
  const phoneId = useId();

  const fieldIds = useMemo<Record<DraftFieldName, string>>(
    () => ({
      slug: slugId,
      name_en: nameEnId,
      name_ar: nameArId,
      description_en: descEnId,
      description_ar: descArId,
      email: emailId,
      phone: phoneId,
    }),
    [slugId, nameEnId, nameArId, descEnId, descArId, emailId, phoneId],
  );

  // Create-mode state.
  const [slugValue, setSlugValue] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createErrors, setCreateErrors] = useState<DraftFieldErrors>({});
  const [createBanner, setCreateBanner] = useState<{
    tone: "error" | "warning" | "info";
    title: string;
    description: string;
    uncertain?: boolean;
  } | null>(null);
  const [checkingSlug, setCheckingSlug] = useState(false);

  // Edit-mode state.
  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    restaurantId: string;
    data: StaffRestaurantDetail;
  } | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    scopeKey: string;
    restaurantId: string;
    status: number | null;
  } | null>(null);
  const [draftValues, setDraftValues] = useState<{
    restaurantId: string;
    values: DraftProfileValues;
  } | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveErrors, setSaveErrors] = useState<DraftFieldErrors>({});
  const [saveNotice, setSaveNotice] = useState<{
    tone: "success" | "info" | "warning" | "error";
    title: string;
    description: string;
  } | null>(null);
  const [staleConflict, setStaleConflict] = useState<string | null>(null);
  const [uncertainSave, setUncertainSave] = useState(false);
  const [recheckingSave, setRecheckingSave] = useState(false);
  const [latestServerSnapshot, setLatestServerSnapshot] = useState<StaffRestaurantDetail | null>(
    null,
  );

  const inFlightRef = useRef(false);
  const epochRef = useRef(0);

  const redirectToSignIn = () => {
    clearDevice();
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnToRef.current)}`);
  };

  useEffect(() => {
    if (!canEdit || !hasRestaurantId || !isValidUuid) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const data = await readStaffRestaurant(rawRestaurantId, session.id, controller.signal);
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        setLoadFailure(null);
        setLoaded({ scopeKey, restaurantId: rawRestaurantId, data });
        setDraftValues(current =>
          current && current.restaurantId === rawRestaurantId
            ? current
            : { restaurantId: rawRestaurantId, values: profileFromDetail(data) },
        );
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (error instanceof RequestError && error.status === 401) {
          redirectToSignIn();
          return;
        }
        setLoaded(null);
        setLoadFailure({
          scopeKey,
          restaurantId: rawRestaurantId,
          status: error instanceof RequestError ? error.status : null,
        });
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [canEdit, hasRestaurantId, isValidUuid, rawRestaurantId, session.id, scopeKey, refreshTick]);

  const activeDetail =
    hasRestaurantId &&
    loaded &&
    loaded.scopeKey === scopeKey &&
    loaded.restaurantId === rawRestaurantId
      ? loaded.data
      : null;

  const activeLoadFailure =
    hasRestaurantId &&
    loadFailure &&
    loadFailure.scopeKey === scopeKey &&
    loadFailure.restaurantId === rawRestaurantId
      ? loadFailure
      : null;

  const isLoading = canEdit && hasRestaurantId && isValidUuid && !activeDetail && !activeLoadFailure;

  const formValues =
    draftValues && draftValues.restaurantId === rawRestaurantId
      ? draftValues.values
      : activeDetail
        ? profileFromDetail(activeDetail)
        : emptyProfile();

  function updateField(field: keyof DraftProfileValues, value: string) {
    setDraftValues({
      restaurantId: rawRestaurantId,
      values: { ...formValues, [field]: value },
    });
    if (saveErrors[field]) {
      const next = { ...saveErrors };
      delete next[field];
      setSaveErrors(next);
    }
    if (saveNotice?.tone === "success") {
      setSaveNotice(null);
    }
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || activeGrantId == null || createBanner?.uncertain) return;
    inFlightRef.current = true;
    setCreateBusy(true);
    setCreateErrors({});
    setCreateBanner(null);

    try {
      const created = await createRestaurantDraft(
        { grant_id: activeGrantId, slug: slugValue },
        session.id,
      );
      setLoaded({ scopeKey, restaurantId: created.id, data: created });
      setDraftValues({ restaurantId: created.id, values: profileFromDetail(created) });
      setSaveErrors({});
      setSaveNotice({
        tone: "success",
        title: en ? "Private draft created." : "تم إنشاء المسودة الخاصة.",
        description: en
          ? "Complete profile details below. This listing stays hidden from customers until published."
          : "أكمل بيانات الملف أدناه. يبقى المطعم مخفيًا عن العملاء حتى يتم نشره.",
      });
      router.push(buildDraftEditHref(created.id, queueQuery));
    } catch (error) {
      if (error instanceof DraftApiError) {
        if (error.status === 401) {
          redirectToSignIn();
          return;
        }
        if (error.uncertain) {
          setCreateBanner({
            tone: "warning",
            title: en ? "Create outcome is uncertain" : "نتيجة الإنشاء غير مؤكدة",
            description: en
              ? "The request did not complete cleanly. Check draft status before retrying to avoid duplicate submissions."
              : "لم يكتمل الطلب بشكل مؤكد. تحقق من حالة المسودة قبل إعادة المحاولة.",
            uncertain: true,
          });
          return;
        }
        const message = error.serverMessage ?? fallbackErrorMessage(error.message, en);
        const nextErrors: DraftFieldErrors =
          Object.keys(error.fieldErrors).length > 0
            ? error.fieldErrors
            : error.message === "invalid_slug" || error.message === "slug_taken"
              ? { slug: message }
              : {};
        setCreateErrors(nextErrors);
        setCreateBanner({
          tone: "error",
          title:
            error.status === 403
              ? en
                ? "Action denied"
                : "تم رفض الإجراء"
              : en
                ? "Could not create draft"
                : "تعذّر إنشاء المسودة",
          description: message,
        });
        focusFirstInvalid(nextErrors, fieldIds);
        return;
      }
      setCreateBanner({
        tone: "warning",
        title: en ? "Create outcome is uncertain" : "نتيجة الإنشاء غير مؤكدة",
        description: en
          ? "Check draft status before retrying."
          : "تحقق من حالة المسودة قبل إعادة المحاولة.",
        uncertain: true,
      });
    } finally {
      inFlightRef.current = false;
      setCreateBusy(false);
    }
  }

  async function handleRecheckCreatedSlug() {
    if (checkingSlug || !slugValue.trim()) return;
    setCheckingSlug(true);
    try {
      const match = await recheckDraftBySlug(slugValue, session.id);
      if (match) {
        setCreateBanner(null);
        router.push(buildDraftEditHref(match.id, queueQuery));
        return;
      }
      setCreateBanner({
        tone: "info",
        title: en ? "No listing found for this slug" : "لم يُعثر على مطعم بهذا المعرّف",
        description: en
          ? "You can retry creating the draft. Duplicate slugs are rejected."
          : "يمكنك إعادة إنشاء المسودة. لا يُسمح بتكرار المعرّف.",
      });
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        redirectToSignIn();
        return;
      }
      setCreateBanner({
        tone: "error",
        title: en ? "Unable to verify draft status" : "تعذّر التحقق من حالة المسودة",
        uncertain: true,
        description: en
          ? "Retry the status check before submitting again."
          : "أعد محاولة التحقق من الحالة قبل الإرسال مجددًا.",
      });
    } finally {
      setCheckingSlug(false);
    }
  }

  async function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || !activeDetail || activeGrantId == null) return;
    if (activeDetail.state === "submitted") return;

    inFlightRef.current = true;
    setSaveBusy(true);
    setSaveErrors({});
    setSaveNotice(null);
    setStaleConflict(null);
    setUncertainSave(false);

    try {
      const saved = await saveRestaurantDraft(
        {
          grant_id: activeGrantId,
          restaurant_id: activeDetail.id,
          revision: activeDetail.revision,
          name_en: formValues.name_en,
          name_ar: formValues.name_ar,
          description_en: formValues.description_en,
          description_ar: formValues.description_ar,
          email: formValues.email,
          phone: formValues.phone,
        },
        session.id,
      );
      setLoaded({ scopeKey, restaurantId: saved.id, data: saved });
      setDraftValues({ restaurantId: saved.id, values: profileFromDetail(saved) });
      setLatestServerSnapshot(null);
      setSaveNotice({
        tone: "success",
        title: en ? "Draft saved." : "تم حفظ المسودة.",
        description: saved.published
          ? en
            ? `Saved as revision ${saved.revision}. Published details remain visible until re-approved and published.`
            : `حُفظت بالإصدار ${saved.revision}. تبقى البيانات المنشورة ظاهرة حتى إعادة الاعتماد والنشر.`
          : en
            ? `Saved as revision ${saved.revision}. This listing remains private.`
            : `حُفظت بالإصدار ${saved.revision}. يبقى هذا المطعم خاصًا.`,
      });
    } catch (error) {
      if (error instanceof DraftApiError) {
        if (error.status === 401) {
          redirectToSignIn();
          return;
        }
        if (error.uncertain) {
          setUncertainSave(true);
          setSaveNotice({
            tone: "warning",
            title: en ? "Save outcome is uncertain" : "نتيجة الحفظ غير مؤكدة",
            description: en
              ? "Your entries were preserved. Check the latest saved version before retrying."
              : "تم الاحتفاظ بالمدخلات. تحقق من آخر نسخة محفوظة قبل إعادة المحاولة.",
          });
          return;
        }
        const message = error.serverMessage ?? fallbackErrorMessage(error.message, en);
        if (error.message === "stale_revision") {
          setStaleConflict(message);
          return;
        }
        if (error.status === 403) {
          setSaveNotice({
            tone: "error",
            title: en ? "Edit denied" : "تم رفض التعديل",
            description: en
              ? "You do not have permission to save this draft."
              : "لا تملك صلاحية حفظ هذه المسودة.",
          });
          return;
        }
        const nextErrors: DraftFieldErrors =
          Object.keys(error.fieldErrors).length > 0
            ? error.fieldErrors
            : error.message === "invalid_phone"
              ? { phone: message }
              : error.message === "invalid_email"
                ? { email: message }
                : {};
        setSaveErrors(nextErrors);
        setSaveNotice({
          tone: "error",
          title: en ? "Could not save draft" : "تعذّر حفظ المسودة",
          description: message,
        });
        focusFirstInvalid(nextErrors, fieldIds);
        return;
      }
      setUncertainSave(true);
      setSaveNotice({
        tone: "warning",
        title: en ? "Save outcome is uncertain" : "نتيجة الحفظ غير مؤكدة",
        description: en
          ? "Your entries were preserved. Check the latest saved version before retrying."
          : "تم الاحتفاظ بالمدخلات. تحقق من آخر نسخة محفوظة قبل إعادة المحاولة.",
      });
    } finally {
      inFlightRef.current = false;
      setSaveBusy(false);
    }
  }

  async function handleReloadLatestRevision() {
    if (!activeDetail || recheckingSave) return;
    setRecheckingSave(true);
    try {
      const latest = await readStaffRestaurant(activeDetail.id, session.id);
      const revisionChanged = latest.revision !== activeDetail.revision;
      setLoaded({ scopeKey, restaurantId: latest.id, data: latest });
      setLatestServerSnapshot(revisionChanged ? latest : null);
      setStaleConflict(null);
      setUncertainSave(false);
      setSaveNotice({
        tone: "info",
        title: en ? "Latest revision loaded" : "تم تحميل أحدث إصدار",
        description: revisionChanged
          ? en
            ? `Server is now at revision ${latest.revision}. Your unsaved form entries were kept so you can review and retry saving.`
            : `الإصدار الحالي على الخادم هو ${latest.revision}. تم الاحتفاظ بمدخلاتك لتتمكن من المراجعة وإعادة الحفظ.`
          : en
            ? `Server is still at revision ${latest.revision}. Your entries were kept; you may retry saving.`
            : `ما يزال الخادم عند الإصدار ${latest.revision}. تم الاحتفاظ بمدخلاتك ويمكنك إعادة المحاولة.`,
      });
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        redirectToSignIn();
        return;
      }
      setSaveNotice({
        tone: "error",
        title: en ? "Unable to check latest version" : "تعذّر التحقق من آخر نسخة",
        description: en
          ? "Retry loading the latest saved draft before saving again."
          : "أعد محاولة تحميل آخر مسودة محفوظة قبل الحفظ مجددًا.",
      });
    } finally {
      setRecheckingSave(false);
    }
  }

  if (!canEdit) {
    return (
      <AccessDeniedState
        title={en ? "Operations permission required" : "مطلوب صلاحية العمليات"}
        description={
          en
            ? "Your platform role does not allow creating or editing restaurant drafts."
            : "صلاحية المنصة الخاصة بك لا تسمح بإنشاء أو تعديل مسودات المطاعم."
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

  if (!hasRestaurantId) {
    return (
      <div className={styles.stack}>
        <div className={styles.metaRow}>
          <Link className={styles.utilityLink} href={backHref}>
            {en ? "Back to queue" : "العودة إلى القائمة"}
          </Link>
          {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={styles.utilityLink} href="/api/v1/staff/console?legacy=1">
            {en ? "Open legacy console" : "فتح اللوحة الحالية"}
          </a>
        </div>

        <FormCard
          title={en ? "New private restaurant" : "مطعم خاص جديد"}
          description={
            en
              ? "Create a private draft listing. It remains hidden from customer discovery and direct links until reviewed and published."
              : "أنشئ مسودة مطعم خاصة. تبقى مخفية عن العملاء والروابط المباشرة حتى المراجعة والنشر."
          }
          busy={createBusy}
          onSubmit={handleCreateSubmit}
          notice={
            createBanner ? (
              <NoticeBanner
                tone={createBanner.tone}
                role={createBanner.tone === "info" ? "status" : "alert"}
                title={createBanner.title}
                action={
                  createBanner.uncertain ? (
                    <Button
                      variant="outline"
                      size="md"
                      width="content"
                      type="button"
                      loading={checkingSlug}
                      onClick={() => void handleRecheckCreatedSlug()}
                    >
                      {en ? "Check draft status" : "التحقق من حالة المسودة"}
                    </Button>
                  ) : undefined
                }
              >
                {createBanner.description}
              </NoticeBanner>
            ) : undefined
          }
          actions={
            <Button
              variant="primary"
              size="md"
              width="content"
              type="submit"
              loading={createBusy}
              disabled={Boolean(createBanner?.uncertain)}
            >
              {en ? "Create private draft" : "إنشاء مسودة خاصة"}
            </Button>
          }
        >
          <FormField
            id={slugId}
            label={en ? "Restaurant slug" : "معرّف رابط المطعم"}
            hint={
              en
                ? "Use lowercase English letters, numbers and hyphens. This link is permanent."
                : "استخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطات. هذا الرابط دائم."
            }
            error={createErrors.slug}
            required
            span="full"
          >
            {controlProps => (
              <input
                {...controlProps}
                name="slug"
                type="text"
                dir="ltr"
                maxLength={80}
                placeholder="olive-cafe"
                value={slugValue}
                readOnly={Boolean(createBanner?.uncertain)}
                onChange={event => {
                  setSlugValue(event.target.value);
                  if (createErrors.slug) {
                    setCreateErrors({});
                  }
                }}
              />
            )}
          </FormField>
        </FormCard>
      </div>
    );
  }

  if (!isValidUuid || activeLoadFailure?.status === 404) {
    return (
      <EmptyState
        title={en ? "Restaurant draft not found" : "مسودة المطعم غير موجودة"}
        description={
          en
            ? "The requested restaurant draft could not be found."
            : "تعذّر العثور على مسودة المطعم المطلوبة."
        }
        action={
          <div className={styles.compactActions}>
            <Link className={styles.utilityLink} href={backHref}>
              {en ? "Back to queue" : "العودة إلى القائمة"}
            </Link>
            <Link className={styles.utilityLink} href="/admin/restaurants/drafts">
              {en ? "Create new draft" : "إنشاء مسودة جديدة"}
            </Link>
          </div>
        }
      />
    );
  }

  const isLocked = activeDetail?.state === "submitted";

  return (
    <div className={styles.stack}>
      <div className={styles.metaRow}>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href={backHref}>
            {en ? "Back to queue" : "العودة إلى القائمة"}
          </Link>
          <Link className={styles.utilityLink} href="/admin/restaurants/drafts">
            {en ? "New draft" : "مسودة جديدة"}
          </Link>
        </div>
        {activeDetail && (
          <div className={styles.compactActions}>
            <Link
              className={styles.utilityLink}
              href={
                queueQuery
                  ? `/admin/restaurants/${encodeURIComponent(activeDetail.id)}?${queueQuery}`
                  : `/admin/restaurants/${encodeURIComponent(activeDetail.id)}`
              }
            >
              {en ? "View read detail" : "عرض التفاصيل"}
            </Link>
            <a className={styles.utilityLink} href={activeDetail.service_links.legacy_detail_href + "&legacy=1"}>
              {en ? "Open in legacy console" : "فتح في اللوحة الحالية"}
            </a>
          </div>
        )}
      </div>

      {isLoading && (
        <LoadingState
          label={en ? "Loading restaurant draft…" : "جارٍ تحميل مسودة المطعم…"}
        />
      )}

      {activeLoadFailure && activeLoadFailure.status === 403 && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "You do not have permission to edit this restaurant draft."
              : "لا تملك صلاحية تعديل مسودة هذا المطعم."
          }
          code="403"
          action={
            <Link className={styles.utilityLink} href={backHref}>
              {en ? "Back to queue" : "العودة إلى القائمة"}
            </Link>
          }
        />
      )}

      {activeLoadFailure &&
        activeLoadFailure.status !== 403 &&
        activeLoadFailure.status !== 404 && (
          <ErrorRetryState
            title={en ? "Unable to load draft" : "تعذّر تحميل المسودة"}
            description={
              en
                ? "The restaurant draft could not be loaded right now. Retry when ready."
                : "تعذّر تحميل مسودة المطعم حاليًا. أعد المحاولة."
            }
            errorCode={activeLoadFailure.status ? String(activeLoadFailure.status) : undefined}
            retryLabel={en ? "Retry" : "إعادة المحاولة"}
            onRetry={() => {
              setLoadFailure(null);
              setRefreshTick(tick => tick + 1);
            }}
          />
        )}

      {activeDetail && (
        <>
          <section className={baseStyles.surfaceCard}>
            <div className={styles.metaRow}>
              <div className={baseStyles.cardHeader}>
                <h2 className={baseStyles.cardTitle}>{activeDetail.title}</h2>
                <p className={baseStyles.cardDescription}>
                  <LtrValue mono>{`/${activeDetail.slug}`}</LtrValue>
                  {" · "}
                  <span>
                    {en
                      ? `Revision ${activeDetail.revision}`
                      : `الإصدار ${activeDetail.revision}`}
                  </span>
                </p>
              </div>
              <div className={styles.badgeRow}>
                <StatusBadge tone={STATE_TONES[activeDetail.state]}>
                  {activeDetail.state_label}
                </StatusBadge>
                {activeDetail.suspended && (
                  <StatusBadge tone="error">{en ? "Suspended" : "موقوف"}</StatusBadge>
                )}
                <StatusBadge tone={activeDetail.published ? "success" : "neutral"}>
                  {activeDetail.published
                    ? en
                      ? "Published"
                      : "منشور"
                    : en
                      ? "Private"
                      : "خاص"}
                </StatusBadge>
              </div>
            </div>
            {activeDetail.reason && (
              <NoticeBanner
                tone={activeDetail.state === "returned" ? "warning" : "success"}
                title={en ? "Review feedback" : "ملاحظات المراجعة"}
              >
                {activeDetail.reason}
              </NoticeBanner>
            )}
            {activeDetail.state === "submitted" && (
              <NoticeBanner
                tone="info"
                title={
                  en
                    ? "Submitted drafts are locked pending review"
                    : "المسودات المرسلة مقفلة قيد المراجعة"
                }
              >
                {en
                  ? "Return or approve this application in the legacy console before making further edits."
                  : "أعد الطلب أو اعتمده في اللوحة الحالية قبل إجراء تعديلات إضافية."}
              </NoticeBanner>
            )}
            {activeDetail.state === "approved" && (
              <NoticeBanner
                tone="info"
                title={
                  en
                    ? "Editing starts a new review cycle"
                    : "يبدأ التعديل دورة مراجعة جديدة"
                }
              >
                {en
                  ? "Saving changes resets the draft for review while the last published version stays visible to customers."
                  : "حفظ التغييرات يعيد المسودة للمراجعة بينما تبقى آخر نسخة منشورة ظاهرة للعملاء."}
              </NoticeBanner>
            )}
          </section>

          <FormCard
            title={en ? "Restaurant profile draft" : "مسودة ملف المطعم"}
            description={
              en
                ? "Field errors keep your valid entries intact so you can correct only what failed."
                : "تُبقي أخطاء الحقول على مدخلاتك الصالحة دون مسح لتتمكن من تصحيح الخطأ فقط."
            }
            busy={saveBusy}
            onSubmit={handleSaveSubmit}
            notice={
              <div className={styles.stack}>
                {staleConflict && (
                  <ConflictBanner
                    title={en ? "Draft updated elsewhere" : "تم تحديث المسودة في مكان آخر"}
                    description={staleConflict}
                    actionLabel={en ? "Reload latest draft" : "إعادة تحميل أحدث مسودة"}
                    busy={recheckingSave}
                    onAction={() => void handleReloadLatestRevision()}
                  />
                )}
                {saveNotice && (
                  <NoticeBanner
                    tone={saveNotice.tone}
                    role={saveNotice.tone === "success" || saveNotice.tone === "info" ? "status" : "alert"}
                    title={saveNotice.title}
                    action={
                      uncertainSave ? (
                        <Button
                          variant="outline"
                          size="md"
                          width="content"
                          type="button"
                          loading={recheckingSave}
                          onClick={() => void handleReloadLatestRevision()}
                        >
                          {en ? "Check latest saved version" : "التحقق من آخر نسخة محفوظة"}
                        </Button>
                      ) : latestServerSnapshot ? (
                        <Button
                          variant="outline"
                          size="md"
                          width="content"
                          type="button"
                          onClick={() => {
                            setDraftValues({
                              restaurantId: latestServerSnapshot.id,
                              values: profileFromDetail(latestServerSnapshot),
                            });
                            setLatestServerSnapshot(null);
                          }}
                        >
                          {en ? "Apply latest saved values" : "اعتماد القيم المحفوظة"}
                        </Button>
                      ) : undefined
                    }
                  >
                    {saveNotice.description}
                  </NoticeBanner>
                )}
              </div>
            }
            actions={
              !isLocked ? (
                <>
                  <Button
                    variant="primary"
                    size="md"
                    width="content"
                    type="submit"
                    loading={saveBusy}
                  >
                    {en ? "Save draft" : "حفظ المسودة"}
                  </Button>
                  {!staleConflict && (<Button
                    variant="outline"
                    size="md"
                    width="content"
                    type="button"
                    disabled={saveBusy || recheckingSave}
                    onClick={() => void handleReloadLatestRevision()}
                  >
                    {en ? "Reload latest draft" : "إعادة تحميل أحدث مسودة"}
                  </Button>)}
                </>
              ) : undefined
            }
          >
            <FormField
              id={nameEnId}
              label={en ? "English name" : "الاسم بالإنجليزية"}
              error={saveErrors.name_en}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  name="name_en"
                  type="text"
                  dir="ltr"
                  maxLength={150}
                  readOnly={isLocked}
                  value={formValues.name_en}
                  onChange={event => updateField("name_en", event.target.value)}
                />
              )}
            </FormField>

            <FormField
              id={nameArId}
              label={en ? "Arabic name" : "الاسم بالعربية"}
              error={saveErrors.name_ar}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  name="name_ar"
                  type="text"
                  dir="rtl"
                  maxLength={150}
                  readOnly={isLocked}
                  value={formValues.name_ar}
                  onChange={event => updateField("name_ar", event.target.value)}
                />
              )}
            </FormField>

            <FormField
              id={descEnId}
              label={en ? "English description" : "الوصف بالإنجليزية"}
              error={saveErrors.description_en}
              span="full"
            >
              {controlProps => (
                <textarea
                  {...controlProps}
                  name="description_en"
                  dir="ltr"
                  rows={4}
                  maxLength={4000}
                  readOnly={isLocked}
                  value={formValues.description_en}
                  onChange={event => updateField("description_en", event.target.value)}
                />
              )}
            </FormField>

            <FormField
              id={descArId}
              label={en ? "Arabic description" : "الوصف بالعربية"}
              error={saveErrors.description_ar}
              span="full"
            >
              {controlProps => (
                <textarea
                  {...controlProps}
                  name="description_ar"
                  dir="rtl"
                  rows={4}
                  maxLength={4000}
                  readOnly={isLocked}
                  value={formValues.description_ar}
                  onChange={event => updateField("description_ar", event.target.value)}
                />
              )}
            </FormField>

            <FormField
              id={emailId}
              label={en ? "Contact email" : "البريد الإلكتروني للتواصل"}
              error={saveErrors.email}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  name="email"
                  type="email"
                  dir="ltr"
                  maxLength={254}
                  readOnly={isLocked}
                  value={formValues.email}
                  onChange={event => updateField("email", event.target.value)}
                />
              )}
            </FormField>

            <FormField
              id={phoneId}
              label={en ? "Contact phone" : "الهاتف للتواصل"}
              error={saveErrors.phone}
            >
              {controlProps => (
                <input
                  {...controlProps}
                  name="phone"
                  type="tel"
                  dir="ltr"
                  maxLength={31}
                  readOnly={isLocked}
                  value={formValues.phone}
                  onChange={event => updateField("phone", event.target.value)}
                />
              )}
            </FormField>
          </FormCard>

          <DetailGrid
            title={en ? "Setup and services" : "الإعداد والخدمات"}
            description={
              en
                ? "Configure delivery zones, drivers, and owner invitations through their service pages."
                : "اضبط مناطق التوصيل والسائقين ودعوات الملاك عبر صفحات الخدمات المخصصة."
            }
            columns={2}
            items={
              activeDetail.warnings.length > 0
                ? activeDetail.warnings.map(warning => ({
                    key: warning.code,
                    label: warning.code,
                    value: <StatusBadge tone="warning">{warning.label}</StatusBadge>,
                  }))
                : [
                    {
                      key: "ok",
                      label: en ? "Status" : "الحالة",
                      value: (
                        <StatusBadge tone="success">
                          {en ? "No setup warnings reported." : "لا توجد تنبيهات إعداد."}
                        </StatusBadge>
                      ),
                    },
                  ]
            }
          />

          <section className={baseStyles.surfaceCard}>
            <div className={styles.compactActions}>
              <a className={styles.utilityLink} href={activeDetail.service_links.delivery_href}>
                {en ? "Delivery zones and fees" : "مناطق التوصيل والرسوم"}
              </a>
              <a className={styles.utilityLink} href={activeDetail.service_links.drivers_href}>
                {en ? "Restaurant drivers" : "سائقو المطعم"}
              </a>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

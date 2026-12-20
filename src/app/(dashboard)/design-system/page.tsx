"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AccessDeniedState,
  ConfirmDialog,
  ConflictBanner,
  DashboardShell,
  DataTable,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FilterBar,
  FilterField,
  FormCard,
  FormField,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
  type DashboardNavItem,
  type DataTableColumn,
  type StatusTone,
} from "@/components/dashboard";
import { Button } from "@/components/ui/button";
import styles from "@/components/dashboard/dashboard.module.css";

type PreviewLang = "ar" | "en";
type PreviewTheme = "light" | "dark";
type PreviewState = "ready" | "loading" | "empty" | "denied" | "error" | "conflict";
type RowStatus = "approved" | "pending" | "disputed" | "held";

type SettlementRow = {
  orderRef: string;
  restaurantAr: string;
  restaurantEn: string;
  settlementRef: string;
  gross: string;
  fees: string;
  net: string;
  currency: string;
  createdAt: string;
  status: RowStatus;
};

const VALID_STATES: readonly PreviewState[] = [
  "ready",
  "loading",
  "empty",
  "denied",
  "error",
  "conflict",
];

// Strictly static design-system fixtures — no backend reads, secrets, or personal data.
const DEMO_ROWS: readonly SettlementRow[] = [
  {
    orderRef: "BB-2026-0412",
    restaurantAr: "سامبورو رامن",
    restaurantEn: "Samboro Ramen",
    settlementRef: "SET-2026-12-001",
    gross: "142.50",
    fees: "-12.75",
    net: "129.75",
    currency: "ILS",
    createdAt: "2026-12-20T09:15Z",
    status: "approved",
  },
  {
    orderRef: "BB-2026-0419",
    restaurantAr: "مخبز الياسمين",
    restaurantEn: "Yasmin Bakery",
    settlementRef: "SET-2026-12-002",
    gross: "88.00",
    fees: "-8.80",
    net: "79.20",
    currency: "ILS",
    createdAt: "2026-12-20T10:40Z",
    status: "pending",
  },
  {
    orderRef: "BB-2026-0427",
    restaurantAr: "بيت الفلافل",
    restaurantEn: "Falafel House",
    settlementRef: "SET-2026-12-003",
    gross: "64.20",
    fees: "-4.20",
    net: "60.00",
    currency: "ILS",
    createdAt: "2026-12-20T11:05Z",
    status: "disputed",
  },
  {
    orderRef: "BB-2026-0433",
    restaurantAr: "شاورما القدس",
    restaurantEn: "Quds Shawarma",
    settlementRef: "SET-2026-12-004",
    gross: "50.00",
    fees: "0.00",
    net: "50.00",
    currency: "ILS",
    createdAt: "2026-12-20T12:20Z",
    status: "held",
  },
];

const STATUS_TONE: Record<RowStatus, StatusTone> = {
  approved: "success",
  pending: "warning",
  disputed: "error",
  held: "neutral",
};

const STATUS_LABELS: Record<RowStatus, { ar: string; en: string }> = {
  approved: { ar: "معتمد", en: "Approved" },
  pending: { ar: "قيد المراجعة", en: "Pending" },
  disputed: { ar: "متنازع عليه", en: "Disputed" },
  held: { ar: "معلّق", en: "Held" },
};

const STATE_LABELS: Record<PreviewState, { ar: string; en: string }> = {
  ready: { ar: "جاهز", en: "Ready" },
  loading: { ar: "تحميل", en: "Loading" },
  empty: { ar: "فارغ", en: "Empty" },
  denied: { ar: "مرفوض", en: "Denied" },
  error: { ar: "خطأ", en: "Error" },
  conflict: { ar: "تعارض", en: "Conflict" },
};

function previewHref(lang: PreviewLang, theme: PreviewTheme, state: PreviewState) {
  return `/design-system?lang=${lang}&theme=${theme}&state=${state}`;
}

function DesignSystemContent() {
  const searchParams = useSearchParams();
  const lang: PreviewLang = searchParams.get("lang") === "en" ? "en" : "ar";
  const theme: PreviewTheme = searchParams.get("theme") === "dark" ? "dark" : "light";
  const rawState = searchParams.get("state") ?? "ready";
  const urlState: PreviewState = VALID_STATES.includes(rawState as PreviewState)
    ? (rawState as PreviewState)
    : "ready";

  const en = lang === "en";
  const [recoveredFromError, setRecoveredFromError] = useState(false);
  const [lastUrlState, setLastUrlState] = useState(urlState);
  if (lastUrlState !== urlState) {
    setLastUrlState(urlState);
    setRecoveredFromError(false);
  }
  const activeState: PreviewState =
    urlState === "error" && recoveredFromError ? "ready" : urlState;

  // Filter state
  const [queryDraft, setQueryDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState<"all" | RowStatus>("all");
  const [dateDraft, setDateDraft] = useState("2026-12-20");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedStatus, setAppliedStatus] = useState<"all" | RowStatus>("all");

  // Form state — values remain intact when validation fails
  const [reference, setReference] = useState("SET-2026-12-001");
  const [email, setEmail] = useState("finance@bloombite.test");
  const [amount, setAmount] = useState("129.75");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{
    reference?: string;
    email?: string;
    amount?: string;
  }>({});
  const [formSaved, setFormSaved] = useState(false);

  // Dialog state and explicit trigger refs for focus return verification
  const [approveOpen, setApproveOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const approveTriggerRef = useRef<HTMLButtonElement>(null);
  const holdTriggerRef = useRef<HTMLButtonElement>(null);

  const filteredRows = useMemo(() => {
    const q = appliedQuery.trim().toLowerCase();
    return DEMO_ROWS.filter(row => {
      if (appliedStatus !== "all" && row.status !== appliedStatus) return false;
      if (!q) return true;
      return (
        row.orderRef.toLowerCase().includes(q) ||
        row.settlementRef.toLowerCase().includes(q) ||
        row.restaurantEn.toLowerCase().includes(q) ||
        row.restaurantAr.includes(appliedQuery.trim())
      );
    });
  }, [appliedQuery, appliedStatus]);

  const navItems: DashboardNavItem[] = [
    {
      id: "overview",
      label: en ? "Overview" : "نظرة عامة",
      href: previewHref(lang, theme, "ready"),
      icon: "Home",
    },
    {
      id: "restaurants",
      label: en ? "Restaurants" : "المطاعم",
      href: previewHref(lang, theme, "ready"),
      icon: "Bag",
      badge: 4,
    },
    {
      id: "settlements",
      label: en ? "Settlements" : "التسويات",
      href: previewHref(lang, theme, activeState),
      icon: "CreditCard",
      active: true,
    },
    {
      id: "reports",
      label: en ? "Reports" : "التقارير",
      href: previewHref(lang, theme, "empty"),
      icon: "Paper",
    },
    {
      id: "settings",
      label: en ? "Settings" : "الإعدادات",
      href: previewHref(lang, theme, "denied"),
      icon: "Settings",
    },
  ];

  const columns: DataTableColumn<SettlementRow>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      dir: "ltr",
      cell: row => <LtrValue mono>{row.orderRef}</LtrValue>,
      footer: en ? "Batch total" : "إجمالي الدفعة",
    },
    {
      key: "restaurant",
      header: en ? "Restaurant" : "المطعم",
      cell: row => (en ? row.restaurantEn : row.restaurantAr),
    },
    {
      key: "settlement",
      header: en ? "Settlement ref" : "مرجع التسوية",
      dir: "ltr",
      priority: "secondary",
      cell: row => <LtrValue mono>{row.settlementRef}</LtrValue>,
    },
    {
      key: "gross",
      header: en ? "Gross" : "الإجمالي",
      align: "end",
      cell: row => <Money value={row.gross} currency={row.currency} />,
      footer: <Money value="344.70" currency="ILS" />,
    },
    {
      key: "fees",
      header: en ? "Fees" : "الرسوم",
      align: "end",
      priority: "secondary",
      cell: row => <Money value={row.fees} currency={row.currency} />,
      footer: <Money value="-25.75" currency="ILS" />,
    },
    {
      key: "net",
      header: en ? "Net payout" : "صافي الدفع",
      align: "end",
      cell: row => <Money value={row.net} currency={row.currency} size="md" />,
      footer: <Money value="318.95" currency="ILS" size="md" />,
    },
    {
      key: "createdAt",
      header: en ? "Timestamp (UTC)" : "الوقت (UTC)",
      priority: "secondary",
      dir: "ltr",
      cell: row => <LtrValue mono>{row.createdAt}</LtrValue>,
    },
    {
      key: "status",
      header: en ? "Status" : "الحالة",
      cell: row => (
        <StatusBadge tone={STATUS_TONE[row.status]}>
          {en ? STATUS_LABELS[row.status].en : STATUS_LABELS[row.status].ar}
        </StatusBadge>
      ),
    },
  ];

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedQuery(queryDraft);
    setAppliedStatus(statusDraft);
  }

  function handleFilterReset() {
    setQueryDraft("");
    setStatusDraft("all");
    setDateDraft("2026-12-20");
    setAppliedQuery("");
    setAppliedStatus("all");
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: { reference?: string; email?: string; amount?: string } = {};
    if (!/^SET-\d{4}-\d{2}-\d{3}$/.test(reference.trim())) {
      nextErrors.reference = en
        ? "Use format SET-YYYY-MM-NNN."
        : "استخدم الصيغة SET-YYYY-MM-NNN.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = en
        ? "Enter a valid contact email."
        : "أدخل بريدًا إلكترونيًا صالحًا.";
    }
    if (!/^\d+\.\d{2}$/.test(amount.trim())) {
      nextErrors.amount = en
        ? "Enter an exact decimal amount (for example 129.75)."
        : "أدخل مبلغًا عشريًا دقيقًا (مثال 129.75).";
    }
    setErrors(nextErrors);
    setFormSaved(Object.keys(nextErrors).length === 0);
  }

  const nextLang: PreviewLang = en ? "ar" : "en";
  const nextTheme: PreviewTheme = theme === "dark" ? "light" : "dark";

  return (
    <DashboardShell
      lang={lang}
      dir={en ? "ltr" : "rtl"}
      theme={theme}
      brandHref={previewHref(lang, theme, "ready")}
      workspaceLabel={en ? "Design system" : "نظام التصميم"}
      title={en ? "Settlement batch review" : "مراجعة دفعة التسوية"}
      subtitle={
        en
          ? "Reference preview for shared BloomBite dashboard tokens, RTL/LTR rules, and accessible controls."
          : "معاينة مرجعية لرموز لوحة تحكم BloomBite المشتركة وقواعد RTL/LTR وعناصر التحكم الميسّرة."
      }
      navItems={navItems}
      navLabel={en ? "Dashboard navigation" : "تنقل لوحة التحكم"}
      openMenuLabel={en ? "Open navigation menu" : "فتح قائمة التنقل"}
      closeMenuLabel={en ? "Close navigation menu" : "إغلاق قائمة التنقل"}
      skipLinkLabel={en ? "Skip to main content" : "الانتقال إلى المحتوى الرئيسي"}
      headerActions={
        <>
          <Link
            className={styles.navLink}
            href={previewHref(nextLang, theme, urlState)}
          >
            {en ? "العربية" : "English"}
          </Link>
          <Link
            className={styles.navLink}
            href={previewHref(lang, nextTheme, urlState)}
          >
            {theme === "dark"
              ? en ? "Light" : "فاتح"
              : en ? "Dark" : "داكن"}
          </Link>
        </>
      }
      pageActions={
        <>
          <Button
            ref={holdTriggerRef}
            variant="destructive"
            size="md"
            width="content"
            onClick={() => setHoldOpen(true)}
          >
            {en ? "Hold payout" : "تعليق الدفعة"}
          </Button>
          <Button
            ref={approveTriggerRef}
            variant="primary"
            size="md"
            width="content"
            onClick={() => setApproveOpen(true)}
          >
            {en ? "Approve batch" : "اعتماد الدفعة"}
          </Button>
        </>
      }
    >
      <nav
        aria-label={en ? "Preview states" : "حالات المعاينة"}
        style={{ display: "flex", flexWrap: "wrap", gap: "var(--spacing-bb-8)" }}
      >
        {VALID_STATES.map(state => (
          <Link
            key={state}
            href={previewHref(lang, theme, state)}
            className={styles.navLink}
            aria-current={urlState === state ? "page" : undefined}
          >
            {en ? STATE_LABELS[state].en : STATE_LABELS[state].ar}
          </Link>
        ))}
      </nav>

      {actionBanner && (
        <NoticeBanner tone="success" title={en ? "Action recorded" : "تم تسجيل الإجراء"}>
          {actionBanner}
        </NoticeBanner>
      )}

      {activeState === "loading" && (
        <LoadingState
          label={en ? "Loading settlement batch…" : "جارٍ تحميل دفعة التسوية…"}
          rows={4}
        />
      )}

      {activeState === "empty" && (
        <EmptyState
          title={en ? "No settlement batches match" : "لا توجد دفعات تسوية مطابقة"}
          description={
            en
              ? "Adjust your filters or choose another reporting date."
              : "عدّل عوامل التصفية أو اختر تاريخ تقرير آخر."
          }
          action={
            <Link
              href={previewHref(lang, theme, "ready")}
              className={styles.navLink}
              aria-current="page"
            >
              {en ? "Clear filters" : "مسح التصفية"}
            </Link>
          }
        />
      )}

      {activeState === "denied" && (
        <AccessDeniedState
          code="403"
          title={en ? "Finance access required" : "يتطلب صلاحية المالية"}
          description={
            en
              ? "Your current workspace grant does not include settlement review permissions."
              : "لا تتضمن صلاحيات مساحة العمل الحالية مراجعة دفعات التسوية."
          }
          action={
            <Link
              href={previewHref(lang, theme, "ready")}
              className={styles.navLink}
              aria-current="page"
            >
              {en ? "Back to workspace" : "العودة لمساحة العمل"}
            </Link>
          }
        />
      )}

      {activeState === "error" && (
        <ErrorRetryState
          errorCode="503"
          title={en ? "Settlement service unavailable" : "خدمة التسويات غير متاحة"}
          description={
            en
              ? "We could not load the latest batch summary. Retry without losing your current view."
              : "تعذّر تحميل ملخص الدفعة الأحدث. أعد المحاولة دون فقدان عرضك الحالي."
          }
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setRecoveredFromError(true)}
        />
      )}

      {(activeState === "ready" || activeState === "conflict") && (
        <>
          {activeState === "conflict" && (
            <ConflictBanner
              title={en ? "Batch updated in another session" : "تم تحديث الدفعة في جلسة أخرى"}
              description={
                en
                  ? "Reload the latest revision before approving payouts to prevent duplicate actions."
                  : "أعد تحميل أحدث نسخة قبل اعتماد الدفعات لمنع تكرار الإجراء."
              }
              actionLabel={en ? "Reload latest" : "إعادة تحميل الأحدث"}
              onAction={() =>
                setActionBanner(
                  en
                    ? "Latest revision preview reloaded."
                    : "تمت إعادة تحميل معاينة أحدث نسخة.",
                )
              }
            />
          )}

          <DetailGrid
            title={en ? "Batch summary" : "ملخص الدفعة"}
            description={
              en
                ? "Mixed-direction references, emails, timestamps, and exact decimal strings."
                : "مراجع وبريد إلكتروني وأوقات ومبالغ عشرية دقيقة متعددة الاتجاهات."
            }
            items={[
              {
                key: "ref",
                label: en ? "Batch reference" : "مرجع الدفعة",
                value: <LtrValue mono>BB-2026-0412</LtrValue>,
              },
              {
                key: "email",
                label: en ? "Finance contact" : "بريد المالية",
                value: <LtrValue>settlement@samboro.test</LtrValue>,
              },
              {
                key: "status",
                label: en ? "Status" : "الحالة",
                value: (
                  <StatusBadge tone="success" icon="CircleCheck">
                    {en ? "Approved" : "معتمد"}
                  </StatusBadge>
                ),
              },
              {
                key: "net",
                label: en ? "Net payout" : "صافي الدفع",
                value: <Money value="318.95" currency="ILS" size="lg" />,
              },
              {
                key: "fees",
                label: en ? "Adjustment / fees" : "الرسوم / التعديل",
                value: <Money value="-25.75" currency="ILS" size="md" />,
              },
              {
                key: "timestamp",
                label: en ? "Generated at (UTC)" : "تاريخ الإنشاء (UTC)",
                value: <LtrValue mono>2026-12-20T14:30:00Z</LtrValue>,
              },
            ]}
          />

          <FilterBar
            ariaLabel={en ? "Filter settlement lines" : "تصفية بنود التسوية"}
            applyLabel={en ? "Apply filters" : "تطبيق التصفية"}
            clearLabel={en ? "Clear" : "مسح"}
            onSubmit={handleFilterSubmit}
            onReset={handleFilterReset}
            summary={
              <span>
                {en
                  ? `${filteredRows.length} of ${DEMO_ROWS.length} orders`
                  : `${filteredRows.length} من ${DEMO_ROWS.length} طلبات`}
              </span>
            }
          >
            <FilterField id="ds-filter-query" label={en ? "Search" : "بحث"}>
              <input
                id="ds-filter-query"
                type="search"
                value={queryDraft}
                onChange={event => setQueryDraft(event.target.value)}
                placeholder={en ? "Order ref or restaurant" : "رقم الطلب أو المطعم"}
              />
            </FilterField>
            <FilterField id="ds-filter-status" label={en ? "Status" : "الحالة"}>
              <select
                id="ds-filter-status"
                value={statusDraft}
                onChange={event => setStatusDraft(event.target.value as "all" | RowStatus)}
              >
                <option value="all">{en ? "All statuses" : "جميع الحالات"}</option>
                <option value="approved">{en ? "Approved" : "معتمد"}</option>
                <option value="pending">{en ? "Pending" : "قيد المراجعة"}</option>
                <option value="disputed">{en ? "Disputed" : "متنازع عليه"}</option>
                <option value="held">{en ? "Held" : "معلّق"}</option>
              </select>
            </FilterField>
            <FilterField id="ds-filter-date" label={en ? "Date (UTC)" : "التاريخ (UTC)"}>
              <input
                id="ds-filter-date"
                type="date"
                value={dateDraft}
                onChange={event => setDateDraft(event.target.value)}
              />
            </FilterField>
          </FilterBar>

          <DataTable
            caption={en ? "Settlement lines (ILS)" : "بنود التسوية (ILS)"}
            columns={columns}
            rows={filteredRows}
            getRowKey={row => row.orderRef}
            showFooter={filteredRows.length > 0}
            wide
            scrollHint={
              en
                ? "Scroll horizontally inside the table to view all columns."
                : "مرّر أفقيًا داخل الجدول لعرض جميع الأعمدة."
            }
            emptyState={
              <EmptyState
                title={en ? "No matching orders" : "لا توجد طلبات مطابقة"}
                description={
                  en
                    ? "Try clearing your search or choosing a different status."
                    : "جرّب مسح البحث أو اختيار حالة أخرى."
                }
                action={
                  <Button
                    variant="outline"
                    size="md"
                    width="content"
                    onClick={handleFilterReset}
                  >
                    {en ? "Clear filters" : "مسح التصفية"}
                  </Button>
                }
              />
            }
          />

          <FormCard
            title={en ? "Record payout adjustment" : "تسجيل تعديل على الدفعة"}
            description={
              en
                ? "Inline field errors link via aria-describedby while keeping valid input values intact."
                : "ترتبط أخطاء الحقول عبر aria-describedby مع الاحتفاظ بجميع القيم الصحيحة المدخلة."
            }
            onSubmit={handleFormSubmit}
            notice={
              formSaved ? (
                <NoticeBanner tone="success">
                  {en
                    ? "Validation passed. Adjustment preview ready."
                    : "نجح التحقق. معاينة التعديل جاهزة."}
                </NoticeBanner>
              ) : undefined
            }
            actions={
              <>
                <Button variant="primary" size="md" width="content" type="submit">
                  {en ? "Save adjustment" : "حفظ التعديل"}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  type="button"
                  onClick={() => {
                    setErrors({});
                    setFormSaved(false);
                  }}
                >
                  {en ? "Reset errors" : "مسح الأخطاء"}
                </Button>
              </>
            }
          >
            <FormField
              id="ds-reference"
              label={en ? "Settlement reference" : "مرجع التسوية"}
              hint={en ? "Format: SET-YYYY-MM-NNN" : "الصيغة: SET-YYYY-MM-NNN"}
              error={errors.reference}
              required
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  dir="ltr"
                  value={reference}
                  onChange={event => {
                    setReference(event.target.value);
                    setFormSaved(false);
                  }}
                />
              )}
            </FormField>

            <FormField
              id="ds-email"
              label={en ? "Finance email" : "بريد المالية"}
              error={errors.email}
              required
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={event => {
                    setEmail(event.target.value);
                    setFormSaved(false);
                  }}
                />
              )}
            </FormField>

            <FormField
              id="ds-amount"
              label={en ? "Amount (ILS)" : "المبلغ (ILS)"}
              hint={en ? "Exact two-decimal string" : "نص عشري بخانتين بدقة"}
              error={errors.amount}
              required
            >
              {controlProps => (
                <input
                  {...controlProps}
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={amount}
                  onChange={event => {
                    setAmount(event.target.value);
                    setFormSaved(false);
                  }}
                />
              )}
            </FormField>

            <FormField
              id="ds-note"
              label={en ? "Review note" : "ملاحظة المراجعة"}
              span="full"
            >
              {controlProps => (
                <textarea
                  {...controlProps}
                  value={note}
                  onChange={event => {
                    setNote(event.target.value);
                    setFormSaved(false);
                  }}
                  placeholder={en ? "Optional context for the ledger" : "ملاحظة اختيارية لدفتر الحسابات"}
                />
              )}
            </FormField>
          </FormCard>
        </>
      )}

      <ConfirmDialog
        open={approveOpen}
        title={en ? "Approve settlement batch?" : "اعتماد دفعة التسوية؟"}
        description={
          en
            ? "Batch BB-2026-0412 will be marked ready for payout."
            : "سيتم وسم الدفعة BB-2026-0412 كجاهزة للصرف."
        }
        confirmLabel={en ? "Confirm approval" : "تأكيد الاعتماد"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        returnFocusRef={approveTriggerRef}
        onClose={() => setApproveOpen(false)}
        onConfirm={() => {
          setApproveOpen(false);
          setActionBanner(
            en
              ? "Preview approval confirmed for BB-2026-0412."
              : "تم تأكيد معاينة الاعتماد للدفعة BB-2026-0412.",
          );
        }}
      />

      <ConfirmDialog
        open={holdOpen}
        role="alertdialog"
        variant="destructive"
        title={en ? "Hold payout batch?" : "تعليق دفعة الصرف؟"}
        description={
          en
            ? "Payouts in BB-2026-0412 will pause until finance resolves open disputes."
            : "سيتوقف صرف الدفعات في BB-2026-0412 حتى تعالج المالية النزاعات المفتوحة."
        }
        confirmLabel={en ? "Hold batch" : "تعليق الدفعة"}
        cancelLabel={en ? "Keep active" : "إبقاء نشطة"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        returnFocusRef={holdTriggerRef}
        onClose={() => setHoldOpen(false)}
        onConfirm={() => {
          setHoldOpen(false);
          setActionBanner(
            en
              ? "Preview hold applied to BB-2026-0412."
              : "تم تطبيق معاينة التعليق على الدفعة BB-2026-0412.",
          );
        }}
      />
    </DashboardShell>
  );
}

export default function DesignSystemPage() {
  return (
    <Suspense fallback={null}>
      <DesignSystemContent />
    </Suspense>
  );
}

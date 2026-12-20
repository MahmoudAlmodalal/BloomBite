"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { api, appRoot, RequestError } from "@/components/identity/api";
import {
  fetchOrder,
  fetchOrders,
  orderStatusLabel,
  type LiveOrder,
} from "@/lib/live-orders";
import {
  clearSubmissionKeyForDraft,
  createSupportCase,
  fetchSupportCase,
  fetchSupportCases,
  fetchSupportFaqs,
  MAX_MESSAGE_LENGTH,
  MAX_SUBJECT_LENGTH,
  normalizeCaseReference,
  reopenSupportCase,
  replySupportCase,
  submissionKeyForDraft,
  supportEventLabel,
  supportResolutionOutcomeLabel,
  supportStatusLabel,
  supportTopicLabel,
  type SupportCase,
  type SupportFaq,
  type SupportLocale,
  type SupportTopic,
  type SupportTopicOption,
} from "@/lib/live-support";
import styles from "./live-help.module.css";

type Props = {
  locale?: SupportLocale;
  theme?: "light" | "dark";
  initialOrderId?: string;
  initialCaseReference?: string;
};

const DEFAULT_TOPICS: SupportTopic[] = [
  "missing_item",
  "wrong_order",
  "quality",
  "delivery_issue",
  "payment_refund",
  "other",
];

function formatTimestamp(iso: string, locale: SupportLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale === "ar" ? "ar-EG" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function localizedRestaurantName(
  names: { en: string; ar: string },
  slug: string,
  locale: SupportLocale,
): string {
  return names[locale] || names.en || names.ar || slug;
}

function createErrorText(err: unknown, locale: SupportLocale): string {
  const en = locale === "en";
  if (err instanceof RequestError) {
    if (err.status === 401 || err.status === 403) {
      return en
        ? "Please sign in with your customer account to open a support case."
        : "يرجى تسجيل الدخول بحساب العميل لفتح طلب دعم.";
    }
    if (err.status === 404) {
      return en
        ? "We could not find that order in your account."
        : "تعذّر العثور على هذا الطلب في حسابك.";
    }
    if (err.status === 409) {
      return en
        ? "This request conflicted with a previous submission. Please refresh and try again."
        : "تعارض هذا الطلب مع إرسال سابق. يرجى التحديث والمحاولة مرة أخرى.";
    }
    if (err.status === 400) {
      return en
        ? "Check your topic and message, then try again."
        : "تحقّق من الموضوع والرسالة ثم حاول مرة أخرى.";
    }
  }
  return en
    ? "Could not submit your support case right now. Please try again."
    : "تعذّر إرسال طلب الدعم حاليًا. يرجى المحاولة مرة أخرى.";
}

function caseActionErrorText(
  err: unknown,
  locale: SupportLocale,
  mode: "reply" | "reopen",
): string {
  const en = locale === "en";
  if (err instanceof RequestError) {
    if (err.status === 401 || err.status === 403) {
      return en
        ? "Please sign in with your customer account to continue."
        : "يرجى تسجيل الدخول بحساب العميل للمتابعة.";
    }
    if (err.status === 404) {
      return en
        ? "We could not find that support case in your account."
        : "تعذّر العثور على طلب الدعم هذا في حسابك.";
    }
    if (err.status === 409) {
      if (mode === "reply") {
        return en
          ? "This case can no longer accept replies. Reopen it if it is resolved, or refresh."
          : "لا يمكن إرسال رد على هذا الطلب حاليًا. أعد فتحه إذا كان محلولًا أو حدّث الصفحة.";
      }
      return en
        ? "This case cannot be reopened in its current status. Please refresh."
        : "لا يمكن إعادة فتح هذا الطلب في حالته الحالية. يرجى تحديث الصفحة.";
    }
    if (err.status === 400) {
      return en
        ? "Check your message and try again."
        : "تحقّق من رسالتك وحاول مرة أخرى.";
    }
  }
  return en
    ? "Could not update your support case right now. Please try again."
    : "تعذّر تحديث طلب الدعم حاليًا. يرجى المحاولة مرة أخرى.";
}

type Refund = {
  id: string;
  status: "completed" | "pending" | "failed" | "rejected";
  confirmed: boolean;
  amount?: string;
  currency?: string;
};

function CaseRefunds({ reference, en }: { reference: string; en: boolean }) {
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ refunds: Refund[] }>("account/support/cases/refunds?reference=" + encodeURIComponent(reference))
      .then(result => { if (active) setRefunds(result.refunds); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [reference]);
  if (failed) return <p>{en ? "Refund status unavailable. Refresh to retry." : "تعذر عرض حالة الاسترداد. حدّث الصفحة للمحاولة مجدداً."}</p>;
  if (!refunds.length) return null;
  return <section className={styles.card}>
    <h2>{en ? "Refunds" : "المبالغ المستردة"}</h2>
    {refunds.map(item => (
      <p key={item.id}>
        {item.confirmed && item.status === "completed" ? (en ? "Refund confirmed" : "تم تأكيد الاسترداد")
          : item.status === "rejected" ? (en ? "Refund request declined" : "رُفض طلب الاسترداد")
          : item.status === "failed" ? (en ? "Refund failed" : "تعذر الاسترداد")
          : (en ? "Refund pending" : "الاسترداد قيد الانتظار")}
        {item.amount && <bdi dir="ltr"> {item.amount} {item.currency}</bdi>}
      </p>
    ))}
  </section>;
}

export function LiveHelpScreen({
  locale = "ar",
  theme = "light",
  initialOrderId,
  initialCaseReference,
}: Props) {
  const en = locale === "en";
  const router = useRouter();
  const root = appRoot(locale, theme);
  const helpHref = `${root}/help`;
  const ordersHref = `${root}/orders`;

  const activePath = useMemo(() => {
    const params = new URLSearchParams();
    if (initialCaseReference) params.set("case", normalizeCaseReference(initialCaseReference));
    else if (initialOrderId) params.set("order", initialOrderId);
    const qs = params.toString();
    return qs ? `${helpHref}?${qs}` : helpHref;
  }, [helpHref, initialCaseReference, initialOrderId]);
  const signInHref = `${root}/sign-in?next=${encodeURIComponent(activePath)}`;

  const [reloadTick, setReloadTick] = useState(0);
  const [faqs, setFaqs] = useState<SupportFaq[]>([]);
  const [topics, setTopics] = useState<SupportTopicOption[]>([]);
  const [faqError, setFaqError] = useState(false);

  const [authState, setAuthState] = useState<"loading" | "authenticated" | "unauthorized" | "failed">("loading");
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [orders, setOrders] = useState<LiveOrder[]>([]);

  const [selectedOrder, setSelectedOrder] = useState<LiveOrder | null>(null);
  const [orderError, setOrderError] = useState<"not_found" | "failed" | null>(null);
  const [orderLoading, setOrderLoading] = useState(Boolean(initialOrderId));

  const [selectedCase, setSelectedCase] = useState<SupportCase | null>(null);
  const [caseError, setCaseError] = useState<"not_found" | "failed" | null>(null);
  const [caseLoading, setCaseLoading] = useState(Boolean(initialCaseReference));

  const [topic, setTopic] = useState<SupportTopic>("delivery_issue");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lookupRef, setLookupRef] = useState(initialCaseReference ?? "");

  const normalizedInitialRef = initialCaseReference
    ? normalizeCaseReference(initialCaseReference)
    : "";
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNotice, setReplyNotice] = useState<{
    ref: string;
    kind: "error" | "success";
    text: string;
  } | null>(null);

  const [reopenDrafts, setReopenDrafts] = useState<Record<string, string>>({});
  const [reopenBusy, setReopenBusy] = useState(false);
  const [reopenNotice, setReopenNotice] = useState<{
    ref: string;
    kind: "error" | "success";
    text: string;
  } | null>(null);

  const replyBody = normalizedInitialRef ? (replyDrafts[normalizedInitialRef] ?? "") : "";
  const replyError =
    replyNotice && replyNotice.ref === normalizedInitialRef && replyNotice.kind === "error"
      ? replyNotice.text
      : null;
  const replySuccess =
    replyNotice !== null &&
    replyNotice.ref === normalizedInitialRef &&
    replyNotice.kind === "success";

  const reopenBody = normalizedInitialRef ? (reopenDrafts[normalizedInitialRef] ?? "") : "";
  const reopenError =
    reopenNotice && reopenNotice.ref === normalizedInitialRef && reopenNotice.kind === "error"
      ? reopenNotice.text
      : null;
  const reopenSuccess =
    reopenNotice !== null &&
    reopenNotice.ref === normalizedInitialRef &&
    reopenNotice.kind === "success";

  useEffect(() => {
    let active = true;
    fetchSupportFaqs(locale)
      .then(result => {
        if (!active) return;
        setFaqs(result.faqs);
        setTopics(result.topics);
        setFaqError(false);
      })
      .catch(() => {
        if (!active) return;
        setFaqError(true);
      });
    return () => {
      active = false;
    };
  }, [locale, reloadTick]);

  useEffect(() => {
    let active = true;
    fetchSupportCases()
      .then(rows => {
        if (!active) return;
        setCases(rows);
        setAuthState("authenticated");
      })
      .catch(err => {
        if (!active) return;
        setCases([]);
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          setAuthState("unauthorized");
        } else {
          setAuthState("failed");
        }
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  useEffect(() => {
    if (authState !== "authenticated") return;
    let active = true;
    fetchOrders("all")
      .then(rows => {
        if (!active) return;
        setOrders(rows);
      })
      .catch(() => {
        if (!active) return;
        setOrders([]);
      });
    return () => {
      active = false;
    };
  }, [authState, reloadTick]);

  useEffect(() => {
    if (!initialOrderId || authState !== "authenticated") return;
    let active = true;
    fetchOrder(initialOrderId)
      .then(order => {
        if (!active) return;
        setSelectedOrder(order);
        setOrderError(null);
      })
      .catch(err => {
        if (!active) return;
        setSelectedOrder(null);
        if (err instanceof RequestError && err.status === 404) {
          setOrderError("not_found");
        } else {
          setOrderError("failed");
        }
      })
      .finally(() => {
        if (active) setOrderLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialOrderId, authState, reloadTick]);

  useEffect(() => {
    if (!initialCaseReference || authState !== "authenticated") return;
    let active = true;
    fetchSupportCase(initialCaseReference)
      .then(row => {
        if (!active) return;
        setSelectedCase(row);
        setCaseError(null);
      })
      .catch(err => {
        if (!active) return;
        setSelectedCase(null);
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          setAuthState("unauthorized");
          setCaseError(null);
        } else if (err instanceof RequestError && err.status === 404) {
          setCaseError("not_found");
        } else {
          setCaseError("failed");
        }
      })
      .finally(() => {
        if (active) setCaseLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialCaseReference, authState, reloadTick]);

  const currentOrder = initialOrderId && selectedOrder?.id === initialOrderId ? selectedOrder : null;
  const currentCase =
    initialCaseReference &&
    selectedCase?.reference === normalizeCaseReference(initialCaseReference)
      ? selectedCase
      : null;

  const sortedFaqs = useMemo(() => {
    if (!currentOrder) return faqs.map(faq => ({ faq, relevant: false }));
    const tagged = faqs.map(faq => ({
      faq,
      relevant: faq.relevant_statuses.includes(currentOrder.order_status),
    }));
    return [
      ...tagged.filter(entry => entry.relevant),
      ...tagged.filter(entry => !entry.relevant),
    ];
  }, [faqs, currentOrder]);

  const topicOptions = topics.length > 0
    ? topics
    : DEFAULT_TOPICS.map(value => ({ value, label: supportTopicLabel(value, locale) }));

  const handleRefresh = () => {
    if (initialOrderId) {
      setOrderLoading(true);
      setOrderError(null);
    }
    if (initialCaseReference) {
      setCaseLoading(true);
      setCaseError(null);
    }
    setReloadTick(tick => tick + 1);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentOrder) return;
    const trimmedMessage = message.trim();
    const trimmedSubject = subject.trim();
    if (!trimmedMessage) {
      setSubmitError(
        en
          ? "Please describe the issue with your order."
          : "يرجى وصف المشكلة التي واجهتها في طلبك.",
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const signature = JSON.stringify({
      order_id: currentOrder.id,
      topic,
      subject: trimmedSubject,
      message: trimmedMessage,
      locale,
    });
    const submissionKey = submissionKeyForDraft(signature);

    try {
      const created = await createSupportCase({
        order_id: currentOrder.id,
        topic,
        subject: trimmedSubject || undefined,
        message: trimmedMessage,
        submission_key: submissionKey,
        locale,
      });
      clearSubmissionKeyForDraft(signature);
      setSelectedCase(created);
      setCaseError(null);
      setCaseLoading(false);
      setCases(prev => [created, ...prev.filter(item => item.id !== created.id)]);
      setSubject("");
      setMessage("");
      setLookupRef(created.reference);
      router.replace(`${helpHref}?case=${encodeURIComponent(created.reference)}`);
    } catch (err) {
      setSubmitError(createErrorText(err, locale));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookup = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeCaseReference(lookupRef);
    if (!normalized) return;
    setCaseLoading(true);
    setCaseError(null);
    router.push(`${helpHref}?case=${encodeURIComponent(normalized)}`);
  };

  const handleReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCase) return;
    const ref = currentCase.reference;
    const trimmed = replyBody.trim();
    if (!trimmed) {
      setReplyNotice({
        ref,
        kind: "error",
        text: en ? "Please enter your reply." : "يرجى كتابة ردك.",
      });
      return;
    }
    setReplyBusy(true);
    setReplyNotice(null);
    const signature = JSON.stringify({ action: "reply", reference: ref, body: trimmed });
    const submissionKey = submissionKeyForDraft(signature);
    try {
      const updated = await replySupportCase({
        reference: ref,
        body: trimmed,
        submission_key: submissionKey,
      });
      clearSubmissionKeyForDraft(signature);
      setSelectedCase(updated);
      setCases(prev => prev.map(row => (row.id === updated.id ? updated : row)));
      setReplyDrafts(prev => ({ ...prev, [ref]: "" }));
      setReplyNotice({ ref, kind: "success", text: "ok" });
    } catch (err) {
      setReplyNotice({ ref, kind: "error", text: caseActionErrorText(err, locale, "reply") });
    } finally {
      setReplyBusy(false);
    }
  };

  const handleReopen = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentCase) return;
    const ref = currentCase.reference;
    const trimmed = reopenBody.trim();
    if (!trimmed) {
      setReopenNotice({
        ref,
        kind: "error",
        text: en
          ? "Please explain why this case still needs help."
          : "يرجى توضيح سبب الحاجة إلى إعادة فتح هذا الطلب.",
      });
      return;
    }
    setReopenBusy(true);
    setReopenNotice(null);
    const signature = JSON.stringify({ action: "reopen", reference: ref, body: trimmed });
    const submissionKey = submissionKeyForDraft(signature);
    try {
      const updated = await reopenSupportCase({
        reference: ref,
        body: trimmed,
        submission_key: submissionKey,
      });
      clearSubmissionKeyForDraft(signature);
      setSelectedCase(updated);
      setCases(prev => prev.map(row => (row.id === updated.id ? updated : row)));
      setReopenDrafts(prev => ({ ...prev, [ref]: "" }));
      setReopenNotice({ ref, kind: "success", text: "ok" });
    } catch (err) {
      setReopenNotice({ ref, kind: "error", text: caseActionErrorText(err, locale, "reopen") });
    } finally {
      setReopenBusy(false);
    }
  };

  return (
    <div className={styles.screen} lang={locale} dir={en ? "ltr" : "rtl"} data-theme={theme}>
      <div className={styles.frame}>
        <header className={styles.header}>
          <Link className={styles.iconButton} href={ordersHref}>
            {en ? "Orders" : "الطلبات"}
          </Link>
          <h1 className={styles.headerTitle}>{en ? "Help & support" : "المساعدة والدعم"}</h1>
          <button
            className={styles.iconButton}
            type="button"
            onClick={handleRefresh}
          >
            {en ? "Refresh" : "تحديث"}
          </button>
        </header>

        <main className={styles.stack} aria-live="polite">
          {authState === "unauthorized" && (
            <section className={styles.card} aria-labelledby="support-signin-title">
              <div className={styles.stateBox}>
                <h2 id="support-signin-title">{en ? "Sign in required" : "يلزم تسجيل الدخول"}</h2>
                <p className={styles.meta}>
                  {en
                    ? "Sign in with your customer account to report an order issue or return to your private support cases."
                    : "سجّل الدخول بحساب العميل للإبلاغ عن مشكلة في طلب أو للعودة إلى طلبات الدعم الخاصة بك."}
                </p>
                <Link className={styles.primaryAction} href={signInHref}>
                  {en ? "Sign in" : "تسجيل الدخول"}
                </Link>
              </div>
            </section>
          )}

          {authState === "failed" && (
            <section className={styles.card} role="alert">
              <div className={styles.stateBox}>
                <h3>{en ? "Could not load support account" : "تعذّر تحميل حساب الدعم"}</h3>
                <p className={styles.meta}>
                  {en
                    ? "Check your connection and try refreshing this page."
                    : "تحقّق من الاتصال وأعد تحديث هذه الصفحة."}
                </p>
                <button className={styles.primaryAction} type="button" onClick={handleRefresh}>
                  {en ? "Retry" : "إعادة المحاولة"}
                </button>
              </div>
            </section>
          )}

          {authState === "authenticated" && initialCaseReference && (
            <section className={styles.card} aria-labelledby="case-detail-title">
              <div className={styles.cardHeader}>
                <h2 id="case-detail-title" className={styles.sectionTitle}>
                  {en ? "Support case" : "طلب الدعم"}
                </h2>
                <Link className={styles.secondaryAction} href={helpHref}>
                  {en ? "All cases" : "كل الطلبات"}
                </Link>
              </div>

              {caseLoading && !currentCase && !caseError && (
                <p className={styles.meta}>
                  {en ? "Loading support case…" : "جارٍ تحميل طلب الدعم…"}
                </p>
              )}

              {caseError === "not_found" && (
                <div className={styles.stateBox} role="alert">
                  <h3>{en ? "Case not found" : "طلب الدعم غير موجود"}</h3>
                  <p className={styles.meta}>
                    {en
                      ? "We could not find a support case with that reference in your account."
                      : "تعذّر العثور على طلب دعم بهذا المرجع في حسابك."}
                  </p>
                  <Link className={styles.secondaryAction} href={helpHref}>
                    {en ? "Back to help" : "العودة إلى المساعدة"}
                  </Link>
                </div>
              )}

              {caseError === "failed" && (
                <div className={styles.stateBox} role="alert">
                  <h3>{en ? "Could not load case" : "تعذّر تحميل طلب الدعم"}</h3>
                  <button className={styles.primaryAction} type="button" onClick={handleRefresh}>
                    {en ? "Retry" : "إعادة المحاولة"}
                  </button>
                </div>
              )}

              {currentCase && (
                <>
                  <div className={styles.cardHeader}>
                    <div>
                      <div className={styles.reference}>
                        <bdi dir="ltr">{currentCase.reference}</bdi>
                      </div>
                      {currentCase.subject && <strong>{currentCase.subject}</strong>}
                    </div>
                    <div className={styles.badges}>
                      <span className={`${styles.badge} ${styles.badgeBrand}`}>
                        {supportStatusLabel(currentCase.status, locale)}
                      </span>
                      <span className={styles.badge}>
                        {supportTopicLabel(currentCase.topic, locale)}
                      </span>
                    </div>
                  </div>

                  <div className={styles.privacyNote}>
                    {en
                      ? "Private case — visible only to your account and the BloomBite support team."
                      : "طلب خاص — يظهر فقط لحسابك ولفريق دعم BloomBite."}
                  </div>

                  <div className={styles.itemCard}>
                    <div className={styles.cardHeader}>
                      <div>
                        <p className={styles.meta}>{en ? "Linked order" : "الطلب المرتبط"}</p>
                        <strong className={styles.reference}>
                          <bdi dir="ltr">{currentCase.order.reference}</bdi>
                        </strong>
                        <p className={styles.meta}>
                          {localizedRestaurantName(
                            currentCase.order.restaurant_name,
                            currentCase.order.restaurant_slug,
                            locale,
                          )}
                        </p>
                      </div>
                      <strong dir="ltr">
                        {currentCase.order.total} {currentCase.order.currency}
                      </strong>
                    </div>
                    <div className={styles.badges}>
                      <span className={styles.badge}>
                        {orderStatusLabel(currentCase.order.order_status, locale)}
                      </span>
                    </div>
                    <div className={styles.actionsRow}>
                      <Link
                        className={styles.textButton}
                        href={`${ordersHref}/${encodeURIComponent(currentCase.order.id)}`}
                      >
                        {en ? "View order details" : "عرض تفاصيل الطلب"}
                      </Link>
                    </div>
                  </div>

                  <CaseRefunds key={currentCase.reference + currentCase.updated_at} reference={currentCase.reference} en={en} />
                  {currentCase.resolution_outcome && (
                    <div className={styles.resolutionCard} role="status">
                      <strong>
                        {en ? "Outcome:" : "النتيجة:"}{" "}
                        {supportResolutionOutcomeLabel(currentCase.resolution_outcome, locale)}
                      </strong>
                      {currentCase.resolution_summary && (
                        <p className={styles.messageBody}>{currentCase.resolution_summary}</p>
                      )}
                      {currentCase.resolved_at && (
                        <span className={styles.meta}>
                          {formatTimestamp(currentCase.resolved_at, locale)}
                        </span>
                      )}
                    </div>
                  )}

                  <div className={styles.field}>
                    <h3 className={styles.label}>
                      {en ? "Messages" : "الرسائل"}
                    </h3>
                    <ul className={styles.messageList}>
                      {currentCase.messages.map(msg => (
                        <li
                          key={msg.id}
                          className={`${styles.messageCard} ${
                            msg.author_role === "support" ? styles.messageCardSupport : ""
                          }`}
                        >
                          <div className={styles.cardHeader}>
                            <strong>
                              {msg.author_role === "customer"
                                ? en
                                  ? "You (private message)"
                                  : "أنت (رسالة خاصة)"
                                : msg.author_role === "support"
                                  ? en
                                    ? "Support team"
                                    : "فريق الدعم"
                                  : en
                                    ? "System update"
                                    : "تحديث النظام"}
                            </strong>
                            <span className={styles.meta}>
                              {formatTimestamp(msg.created_at, locale)}
                            </span>
                          </div>
                          <p className={styles.messageBody}>{msg.body}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {currentCase.events && currentCase.events.length > 0 && (
                    <div className={styles.field}>
                      <h3 className={styles.label}>
                        {en ? "Progress & history" : "التقدم والسجل"}
                      </h3>
                      <ul className={styles.timelineList}>
                        {currentCase.events.map(ev => (
                          <li key={ev.id} className={styles.timelineItem}>
                            <span>
                              <strong>{supportEventLabel(ev.event_type, locale)}</strong>
                              {ev.from_status && ev.to_status && ev.from_status !== ev.to_status && (
                                <>
                                  {" · "}
                                  {supportStatusLabel(ev.from_status, locale)} →{" "}
                                  {supportStatusLabel(ev.to_status, locale)}
                                </>
                              )}
                            </span>
                            <span className={styles.meta}>
                              {formatTimestamp(ev.created_at, locale)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(currentCase.can_reply ??
                    (currentCase.status !== "resolved" && currentCase.status !== "closed")) && (
                    <form className={styles.form} onSubmit={handleReply}>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor="support-reply-body">
                          {en ? "Reply privately" : "إرسال رد خاص"}
                        </label>
                        <textarea
                          id="support-reply-body"
                          className={styles.textarea}
                          maxLength={MAX_MESSAGE_LENGTH}
                          disabled={replyBusy}
                          required
                          value={replyBody}
                          onChange={event => {
                            const value = event.target.value;
                            setReplyDrafts(prev => ({ ...prev, [currentCase.reference]: value }));
                            if (replyNotice?.ref === currentCase.reference) setReplyNotice(null);
                          }}
                          placeholder={
                            en
                              ? "Add a private follow-up for the support team…"
                              : "أضف متابعة خاصة لفريق الدعم…"
                          }
                        />
                      </div>
                      {replyError && (
                        <p className={styles.errorText} role="alert">
                          {replyError}
                        </p>
                      )}
                      {replySuccess && (
                        <p className={styles.successText} role="status">
                          {en ? "Reply sent privately." : "تم إرسال ردك الخاص."}
                        </p>
                      )}
                      <div className={styles.actionsRow}>
                        <button className={styles.primaryAction} type="submit" disabled={replyBusy}>
                          {replyBusy
                            ? en
                              ? "Sending…"
                              : "جارٍ الإرسال…"
                            : en
                              ? "Send reply"
                              : "إرسال الرد"}
                        </button>
                      </div>
                    </form>
                  )}

                  {reopenSuccess && (
                    <p className={styles.successText} role="status">
                      {en ? "Case reopened." : "تمت إعادة فتح الطلب."}
                    </p>
                  )}
                  {(currentCase.can_reopen ?? currentCase.status === "resolved") && (
                    <form className={styles.form} onSubmit={handleReopen}>
                      <div className={styles.field}>
                        <label className={styles.label} htmlFor="support-reopen-body">
                          {en ? "Still unresolved? Reopen this case" : "لم تُحل المشكلة؟ أعد فتح الطلب"}
                        </label>
                        <textarea
                          id="support-reopen-body"
                          className={styles.textarea}
                          maxLength={MAX_MESSAGE_LENGTH}
                          disabled={reopenBusy}
                          required
                          value={reopenBody}
                          onChange={event => {
                            const value = event.target.value;
                            setReopenDrafts(prev => ({ ...prev, [currentCase.reference]: value }));
                            if (reopenNotice?.ref === currentCase.reference) setReopenNotice(null);
                          }}
                          placeholder={
                            en
                              ? "Tell us what still needs attention. Your conversation history will be kept."
                              : "أخبرنا بما لا يزال يحتاج للمراجعة. سيُحفظ سجل المحادثة كاملًا."
                          }
                        />
                      </div>
                      {reopenError && (
                        <p className={styles.errorText} role="alert">
                          {reopenError}
                        </p>
                      )}
                      <div className={styles.actionsRow}>
                        <button className={styles.primaryAction} type="submit" disabled={reopenBusy}>
                          {reopenBusy
                            ? en
                              ? "Reopening…"
                              : "جارٍ إعادة الفتح…"
                            : en
                              ? "Reopen case"
                              : "إعادة فتح الطلب"}
                        </button>
                      </div>
                    </form>
                  )}

                  {currentCase.status === "closed" && (
                    <p className={styles.privacyNote}>
                      {en
                        ? "This case is closed and can no longer receive replies or be reopened."
                        : "هذا الطلب مغلق ولا يمكن إرسال ردود إليه أو إعادة فتحه."}
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {authState === "authenticated" && initialOrderId && (
            <section className={styles.card} aria-labelledby="new-case-title">
              <div className={styles.cardHeader}>
                <h2 id="new-case-title" className={styles.sectionTitle}>
                  {en ? "Report an issue with this order" : "الإبلاغ عن مشكلة في هذا الطلب"}
                </h2>
                <Link className={styles.secondaryAction} href={ordersHref}>
                  {en ? "Orders" : "الطلبات"}
                </Link>
              </div>

              {orderLoading && !currentOrder && !orderError && (
                <p className={styles.meta}>
                  {en ? "Loading selected order…" : "جارٍ تحميل الطلب المختار…"}
                </p>
              )}

              {orderError === "not_found" && (
                <div className={styles.stateBox} role="alert">
                  <h3>{en ? "Order not found" : "الطلب غير موجود"}</h3>
                  <p className={styles.meta}>
                    {en
                      ? "You can only open a support case for one of your own orders."
                      : "يمكنك فتح طلب دعم لطلباتك الخاصة فقط."}
                  </p>
                  <Link className={styles.secondaryAction} href={ordersHref}>
                    {en ? "Back to orders" : "العودة إلى الطلبات"}
                  </Link>
                </div>
              )}

              {orderError === "failed" && (
                <div className={styles.stateBox} role="alert">
                  <h3>{en ? "Could not load order" : "تعذّر تحميل الطلب"}</h3>
                  <button className={styles.primaryAction} type="button" onClick={handleRefresh}>
                    {en ? "Retry" : "إعادة المحاولة"}
                  </button>
                </div>
              )}

              {currentOrder && (
                <>
                  <div className={styles.itemCard}>
                    <div className={styles.cardHeader}>
                      <div>
                        <strong className={styles.reference}>
                          <bdi dir="ltr">{currentOrder.reference}</bdi>
                        </strong>
                        <p className={styles.meta}>
                          {localizedRestaurantName(
                            currentOrder.restaurant_name,
                            currentOrder.restaurant_slug,
                            locale,
                          )}
                        </p>
                      </div>
                      <strong dir="ltr">
                        {currentOrder.total} {currentOrder.currency}
                      </strong>
                    </div>
                    <div className={styles.badges}>
                      <span className={styles.badge}>
                        {orderStatusLabel(currentOrder.order_status, locale)}
                      </span>
                    </div>
                    <Link
                      className={styles.textButton}
                      href={`${ordersHref}/${encodeURIComponent(currentOrder.id)}`}
                    >
                      {en ? "View order details" : "عرض تفاصيل الطلب"}
                    </Link>
                  </div>

                  <p className={styles.privacyNote}>
                    {en
                      ? "Describe the issue once below. Your message stays private between you and support, and you will get a case reference to return to it."
                      : "صِف المشكلة مرة واحدة أدناه. تبقى رسالتك خاصة بينك وبين الدعم، وستحصل على مرجع ثابت للعودة إليها."}
                  </p>

                  <form className={styles.form} onSubmit={handleSubmit}>
                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="support-topic">
                        {en ? "Issue topic" : "موضوع المشكلة"}
                      </label>
                      <select
                        id="support-topic"
                        className={styles.select}
                        value={topic}
                        disabled={submitting}
                        onChange={event => setTopic(event.target.value as SupportTopic)}
                      >
                        {topicOptions.map(option => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="support-subject">
                        {en ? "Summary (optional)" : "ملخص قصير (اختياري)"}
                      </label>
                      <input
                        id="support-subject"
                        className={styles.input}
                        type="text"
                        maxLength={MAX_SUBJECT_LENGTH}
                        disabled={submitting}
                        value={subject}
                        onChange={event => setSubject(event.target.value)}
                        placeholder={
                          en ? "e.g., Missing soup cup" : "مثال: صنف مفقود من الطلب"
                        }
                      />
                    </div>

                    <div className={styles.field}>
                      <label className={styles.label} htmlFor="support-message">
                        {en ? "Private message" : "الرسالة الخاصة"}
                      </label>
                      <textarea
                        id="support-message"
                        className={styles.textarea}
                        maxLength={MAX_MESSAGE_LENGTH}
                        disabled={submitting}
                        required
                        value={message}
                        onChange={event => {
                          setMessage(event.target.value);
                          if (submitError) setSubmitError(null);
                        }}
                        placeholder={
                          en
                            ? "Tell us what happened with this order…"
                            : "أخبرنا بما حدث في هذا الطلب…"
                        }
                      />
                    </div>

                    {submitError && (
                      <p className={styles.errorText} role="alert">
                        {submitError}
                      </p>
                    )}

                    <div className={styles.actionsRow}>
                      <button
                        className={styles.primaryAction}
                        type="submit"
                        disabled={submitting}
                      >
                        {submitting
                          ? en
                            ? "Opening case…"
                            : "جارٍ فتح الطلب…"
                          : en
                            ? "Open support case"
                            : "فتح طلب دعم"}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </section>
          )}

          {authState === "authenticated" && !initialOrderId && !initialCaseReference && orders.length > 0 && (
            <section className={styles.card} aria-labelledby="pick-order-title">
              <h2 id="pick-order-title" className={styles.sectionTitle}>
                {en ? "Need help with an order?" : "هل تحتاج مساعدة في طلب؟"}
              </h2>
              <p className={styles.meta}>
                {en
                  ? "Select an order to view relevant help topics and open a private support case."
                  : "اختر طلبًا لعرض الأسئلة المناسبة وفتح طلب دعم خاص."}
              </p>
              <ul className={styles.orderList}>
                {orders.slice(0, 5).map(order => (
                  <li key={order.id}>
                    <Link
                      className={styles.itemCard}
                      href={`${helpHref}?order=${encodeURIComponent(order.id)}`}
                      onClick={() => {
                        setOrderLoading(true);
                        setOrderError(null);
                      }}
                    >
                      <div className={styles.cardHeader}>
                        <div>
                          <strong className={styles.reference}>
                            <bdi dir="ltr">{order.reference}</bdi>
                          </strong>
                          <p className={styles.meta}>
                            {localizedRestaurantName(
                              order.restaurant_name,
                              order.restaurant_slug,
                              locale,
                            )}
                          </p>
                        </div>
                        <span className={styles.badge}>
                          {orderStatusLabel(order.order_status, locale)}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={styles.card} aria-labelledby="support-faqs-title">
            <h2 id="support-faqs-title" className={styles.sectionTitle}>
              {en ? "Frequently asked questions" : "الأسئلة الشائعة"}
            </h2>
            {faqError && (
              <p className={styles.errorText} role="alert">
                {en
                  ? "Could not load help articles right now."
                  : "تعذّر تحميل الأسئلة الشائعة حاليًا."}
              </p>
            )}
            <div className={styles.faqList}>
              {sortedFaqs.map(({ faq, relevant }) => (
                <details
                  key={faq.id}
                  className={`${styles.faqItem} ${relevant ? styles.faqItemRelevant : ""}`}
                >
                  <summary className={styles.faqSummary}>
                    <span>{faq.question}</span>
                    {relevant && (
                      <span className={`${styles.badge} ${styles.badgeBrand}`}>
                        {en ? "Relevant" : "ذو صلة"}
                      </span>
                    )}
                  </summary>
                  <div className={styles.faqBody}>
                    <p>{faq.answer}</p>
                    {currentOrder && (
                      <div className={styles.faqActions}>
                        <button
                          type="button"
                          className={styles.textButton}
                          onClick={() => setTopic(faq.topic)}
                        >
                          {en
                            ? "Use this topic for your case"
                            : "استخدم هذا الموضوع لطلب الدعم"}
                        </button>
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </section>

          {authState === "authenticated" && (
            <section className={styles.card} aria-labelledby="case-history-title">
              <div className={styles.cardHeader}>
                <h2 id="case-history-title" className={styles.sectionTitle}>
                  {en ? "Your support cases" : "سجل طلبات الدعم"}
                </h2>
              </div>

              <form className={styles.inlineForm} onSubmit={handleLookup}>
                <label className={styles.label} htmlFor="support-case-lookup" style={{ width: "100%" }}>
                  {en ? "Find case by reference" : "البحث عن طلب دعم بالمرجع"}
                </label>
                <input
                  id="support-case-lookup"
                  className={styles.input}
                  type="text"
                  dir="ltr"
                  value={lookupRef}
                  onChange={event => setLookupRef(event.target.value)}
                  placeholder="SC-1A2B3C4D"
                />
                <button className={styles.secondaryAction} type="submit">
                  {en ? "Open case" : "عرض الطلب"}
                </button>
              </form>

              {cases.length === 0 ? (
                <p className={styles.meta}>
                  {en
                    ? "You have not opened any support cases yet."
                    : "لم تفتح أي طلبات دعم بعد."}
                </p>
              ) : (
                <ul className={styles.caseList}>
                  {cases.map(row => (
                    <li key={row.id}>
                      <Link
                        className={styles.itemCard}
                        href={`${helpHref}?case=${encodeURIComponent(row.reference)}`}
                        onClick={() => {
                          setSelectedCase(row);
                          setCaseError(null);
                        }}
                      >
                        <div className={styles.cardHeader}>
                          <div>
                            <strong className={styles.reference}>
                              <bdi dir="ltr">{row.reference}</bdi>
                            </strong>
                            <p className={styles.meta}>
                              {en ? "Order" : "الطلب"}{" "}
                              <bdi dir="ltr">{row.order.reference}</bdi> ·{" "}
                              {localizedRestaurantName(
                                row.order.restaurant_name,
                                row.order.restaurant_slug,
                                locale,
                              )}
                            </p>
                          </div>
                          <div className={styles.badges}>
                            <span className={`${styles.badge} ${styles.badgeBrand}`}>
                              {supportStatusLabel(row.status, locale)}
                            </span>
                            <span className={styles.badge}>
                              {supportTopicLabel(row.topic, locale)}
                            </span>
                          </div>
                        </div>
                        {row.initial_message && (
                          <p className={styles.messageBody}>{row.initial_message.body}</p>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

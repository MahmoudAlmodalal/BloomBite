"use client";

import { useId, useState, type FormEvent } from "react";
import { api, RequestError } from "@/components/identity/api";
import styles from "./report-review-button.module.css";

const MAX_DETAILS_LENGTH = 500;

const REASONS = [
  { value: "spam", en: "Spam or promotional", ar: "رسالة مزعجة أو ترويجية" },
  { value: "harassment", en: "Harassment or abuse", ar: "إساءة أو مضايقة" },
  { value: "off_topic", en: "Off-topic", ar: "خارج عن الموضوع" },
  { value: "personal_info", en: "Personal information", ar: "معلومات شخصية" },
  { value: "inappropriate", en: "Inappropriate content", ar: "محتوى غير لائق" },
  { value: "other", en: "Other", ar: "أخرى" },
] as const;

type ReportReason = (typeof REASONS)[number]["value"];

type ReportReceipt = {
  report: {
    id: string;
    review_id: string;
    reason: ReportReason;
    status: "open";
    created_at: string;
  };
};

export type ReportReviewButtonProps = {
  reviewId: string;
  lang: "ar" | "en";
};

function resolveErrorMessage(err: unknown, en: boolean): string {
  if (err instanceof RequestError) {
    if (err.message === "invalid_reason") {
      return en ? "Select a reason for your report." : "اختر سبب البلاغ.";
    }
    if (err.message === "invalid_details") {
      return en
        ? "Please keep details under 500 characters."
        : "يرجى ألا تتجاوز التفاصيل 500 حرف.";
    }
    if (err.status === 404 || err.message === "review_not_found") {
      return en ? "This review is no longer available." : "لم يعد هذا التقييم متاحًا.";
    }
    if (err.message === "retry") {
      return en
        ? "Please try submitting your report again."
        : "يرجى إعادة محاولة إرسال البلاغ.";
    }
  }
  return en
    ? "Could not submit your report right now. Please try again."
    : "تعذّر إرسال البلاغ حاليًا. يرجى المحاولة مرة أخرى.";
}

export function ReportReviewButton({ reviewId, lang }: ReportReviewButtonProps) {
  const en = lang === "en";
  const panelId = useId();
  const reasonId = useId();
  const detailsId = useId();

  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!reason) {
      setErrorMessage(en ? "Select a reason for your report." : "اختر سبب البلاغ.");
      return;
    }
    const trimmedDetails = details.trim();
    if (trimmedDetails.length > MAX_DETAILS_LENGTH) {
      setErrorMessage(
        en
          ? "Please keep details under 500 characters."
          : "يرجى ألا تتجاوز التفاصيل 500 حرف.",
      );
      return;
    }

    setSubmitting(true);
    try {
      await api<ReportReceipt>("account/review-reports", {
        review_id: reviewId,
        reason,
        details: trimmedDetails,
      });
      setSubmitted(true);
      setOpen(false);
      setReason("");
      setDetails("");
      setStatusMessage(
        en
          ? "Report submitted for private review."
          : "تم إرسال البلاغ للمراجعة الخاصة.",
      );
    } catch (err) {
      if (err instanceof RequestError && err.message === "already_reported") {
        setSubmitted(true);
        setOpen(false);
        setStatusMessage(
          en
            ? "You already have an open report for this review."
            : "لديك بلاغ مفتوح بالفعل لهذا التقييم.",
        );
      } else {
        setErrorMessage(resolveErrorMessage(err, en));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.wrapper} data-report-review={reviewId}>
      {statusMessage && (
        <p className={styles.status} role="status">
          {statusMessage}
        </p>
      )}

      {!submitted && (
        <button
          type="button"
          className={styles.trigger}
          aria-expanded={open}
          aria-controls={panelId}
          data-report-review-trigger={reviewId}
          onClick={() => {
            setOpen(value => !value);
            setErrorMessage(null);
          }}
        >
          {en ? "Report review" : "الإبلاغ عن التقييم"}
        </button>
      )}

      {open && !submitted && (
        <form
          id={panelId}
          className={styles.form}
          aria-label={en ? "Report review" : "الإبلاغ عن التقييم"}
          onSubmit={handleSubmit}
          noValidate
        >
          <p className={styles.note}>
            {en
              ? "Reports are reviewed privately. Your identity is never shown publicly."
              : "تُراجع البلاغات بخصوصية تامة، ولا تظهر هويتك للعامة."}
          </p>

          <label htmlFor={reasonId} className={styles.field}>
            <span>{en ? "Reason" : "سبب الإبلاغ"}</span>
            <select
              id={reasonId}
              name="reason"
              value={reason}
              disabled={submitting}
              onChange={event => {
                setReason(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              required
            >
              <option value="">{en ? "Choose a reason" : "اختر سببًا"}</option>
              {REASONS.map(option => (
                <option key={option.value} value={option.value}>
                  {en ? option.en : option.ar}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={detailsId} className={styles.field}>
            <span>{en ? "Details (optional)" : "تفاصيل إضافية (اختياري)"}</span>
            <textarea
              id={detailsId}
              name="details"
              rows={3}
              maxLength={MAX_DETAILS_LENGTH}
              dir="auto"
              value={details}
              disabled={submitting}
              onChange={event => {
                setDetails(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />
          </label>

          {errorMessage && (
            <p className={styles.error} role="alert">
              {errorMessage}
            </p>
          )}

          <div className={styles.actions}>
            <button type="submit" className={styles.submit} disabled={submitting}>
              {submitting
                ? en
                  ? "Submitting…"
                  : "جارٍ الإرسال…"
                : en
                  ? "Submit report"
                  : "إرسال البلاغ"}
            </button>
            <button
              type="button"
              className={styles.cancel}
              disabled={submitting}
              onClick={() => {
                setOpen(false);
                setErrorMessage(null);
              }}
            >
              {en ? "Cancel" : "إلغاء"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

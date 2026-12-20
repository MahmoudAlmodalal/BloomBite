"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { api, RequestError } from "@/components/identity/api";
import type { LiveOrder } from "@/lib/live-orders";
import styles from "./live-orders.module.css";
import reviewStyles from "./order-review-section.module.css";

const MAX_TEXT_LENGTH = 1000;
const RATINGS = [1, 2, 3, 4, 5] as const;

export type OrderReview = {
  id: string;
  order_id: string;
  customer_id: number;
  restaurant_id: string;
  rating: number;
  text: string;
  status: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReviewLookupResponse = {
  order_id: string;
  restaurant_id: string;
  eligible: boolean;
  review: OrderReview | null;
};

export type OrderReviewSectionProps = {
  order: LiveOrder;
  locale: "ar" | "en";
};

function parseReview(data?: Record<string, unknown>): OrderReview | null {
  if (!data || !data.review || typeof data.review !== "object") return null;
  const candidate = data.review as Partial<OrderReview>;
  if (typeof candidate.id !== "string" || typeof candidate.rating !== "number") return null;
  return candidate as OrderReview;
}

function ratingSummary(rating: number, en: boolean): string {
  return en ? `${rating} out of 5 stars` : `${rating} من 5 نجوم`;
}

function radioLabel(value: number, en: boolean): string {
  if (en) return `${value} ${value === 1 ? "star" : "stars"}`;
  return `${value} من 5 نجوم`;
}

function resolveSubmitError(err: unknown, en: boolean): string {
  if (err instanceof RequestError) {
    if (err.message === "invalid_rating") {
      return en ? "Select a rating from 1 to 5 stars." : "اختر تقييمًا من 1 إلى 5 نجوم.";
    }
    if (err.message === "invalid_text") {
      return en
        ? "Please keep your review under 1000 characters."
        : "يرجى ألا يتجاوز التقييم 1000 حرف.";
    }
    if (err.message === "order_not_delivered") {
      return en
        ? "Only delivered orders can be reviewed."
        : "يمكن تقييم الطلبات التي تم توصيلها فقط.";
    }
    if (err.status === 401 || err.status === 403) {
      return en
        ? "Please sign in again to submit a review."
        : "يرجى تسجيل الدخول مجددًا لإرسال التقييم.";
    }
    if (err.status === 404) {
      return en ? "Order not found." : "الطلب غير موجود.";
    }
  }
  return en
    ? "Could not submit your review right now. Please try again."
    : "تعذّر إرسال التقييم حاليًا. يرجى المحاولة مرة أخرى.";
}

export function OrderReviewSection({ order, locale }: OrderReviewSectionProps) {
  const en = locale === "en";
  const headingId = useId();
  const radioName = useId();
  const textId = useId();

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [eligible, setEligible] = useState(false);
  const [review, setReview] = useState<OrderReview | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState(false);

  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<ReviewLookupResponse>(`account/reviews?order_id=${encodeURIComponent(order.id)}`)
      .then(result => {
        if (!active) return;
        setReview(result.review);
        setEligible(result.eligible);
        setLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [order.id, reloadTick]);

  const handleRetry = () => {
    setLoading(true);
    setLoadFailed(false);
    setReloadTick(tick => tick + 1);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (rating === null) {
      setSubmitError(en ? "Select a rating from 1 to 5 stars." : "اختر تقييمًا من 1 إلى 5 نجوم.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const trimmed = text.trim();
    try {
      const result = await api<{ review: OrderReview }>("account/reviews", {
        order_id: order.id,
        rating,
        ...(trimmed ? { text: trimmed } : {}),
      });
      setReview(result.review);
      setEligible(false);
      setDuplicateNotice(false);
    } catch (err) {
      if (err instanceof RequestError && err.status === 409 && err.message === "review_exists") {
        const existing = parseReview(err.data);
        if (existing) {
          setReview(existing);
          setEligible(false);
          setDuplicateNotice(true);
          return;
        }
        handleRetry();
        return;
      }
      setSubmitError(resolveSubmitError(err, en));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section className={styles.card} aria-labelledby={headingId}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {en ? "Order review" : "تقييم الطلب"}
        </h2>
        <p className={styles.meta}>{en ? "Loading review…" : "جارٍ تحميل التقييم…"}</p>
      </section>
    );
  }

  if (loadFailed) {
    return (
      <section className={styles.card} aria-labelledby={headingId}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {en ? "Order review" : "تقييم الطلب"}
        </h2>
        <p role="alert" className={reviewStyles.error}>
          {en ? "Could not load your review." : "تعذّر تحميل التقييم."}
        </p>
        <div>
          <button type="button" className={styles.iconButton} onClick={handleRetry}>
            {en ? "Retry" : "إعادة المحاولة"}
          </button>
        </div>
      </section>
    );
  }

  if (review) {
    return (
      <section className={styles.card} aria-labelledby={headingId}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {en ? "Your review" : "تقييمك"}
        </h2>
        {duplicateNotice && (
          <p className={styles.meta}>
            {en ? "This order was already reviewed." : "تم تقييم هذا الطلب بالفعل."}
          </p>
        )}
        <div className={reviewStyles.stars} aria-hidden="true">
          {RATINGS.map(value => (
            <span key={value}>{value <= review.rating ? "★" : "☆"}</span>
          ))}
        </div>
        <p className={styles.meta}>{ratingSummary(review.rating, en)}</p>
        {review.text ? (
          <p className={reviewStyles.comment}>{review.text}</p>
        ) : (
          <p className={styles.meta}>{en ? "No written comment" : "بدون تعليق مكتوب"}</p>
        )}
      </section>
    );
  }

  if (!eligible) {
    return null;
  }

  const restaurantName =
    order.restaurant_name[locale] || order.restaurant_name.en || order.restaurant_slug;

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.sectionTitle}>
        {en ? "Rate your order" : "قيّم طلبك"}
      </h2>
      <p className={styles.meta}>{restaurantName}</p>
      <form className={reviewStyles.form} onSubmit={handleSubmit} noValidate>
        <fieldset className={reviewStyles.fieldset} disabled={submitting}>
          <legend className={reviewStyles.legend}>{en ? "Rating" : "التقييم"}</legend>
          <div className={reviewStyles.ratings}>
            {RATINGS.map(value => {
              const selected = rating === value;
              return (
                <label
                  key={value}
                  className={`${reviewStyles.ratingOption} ${
                    selected ? reviewStyles.ratingOptionSelected : ""
                  }`}
                >
                  <input
                    className={reviewStyles.ratingInput}
                    type="radio"
                    name={radioName}
                    value={value}
                    checked={selected}
                    aria-label={radioLabel(value, en)}
                    onChange={() => {
                      setRating(value);
                      if (submitError) setSubmitError(null);
                    }}
                  />
                  <span aria-hidden="true">★ {value}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <label htmlFor={textId} className={reviewStyles.legend}>
          {en ? "Review (optional)" : "التقييم (اختياري)"}
        </label>
        <textarea
          id={textId}
          className={reviewStyles.textarea}
          value={text}
          maxLength={MAX_TEXT_LENGTH}
          rows={3}
          disabled={submitting}
          onChange={event => {
            setText(event.target.value);
            if (submitError) setSubmitError(null);
          }}
          placeholder={en ? "Share how your order was…" : "شاركنا تجربتك مع الطلب…"}
        />

        {submitError && (
          <p role="alert" className={reviewStyles.error}>
            {submitError}
          </p>
        )}

        <div>
          <button type="submit" className={styles.primaryAction} disabled={submitting}>
            {submitting
              ? en
                ? "Submitting…"
                : "جارٍ الإرسال…"
              : en
                ? "Submit review"
                : "إرسال التقييم"}
          </button>
        </div>
      </form>
    </section>
  );
}

"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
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

export type OrderReviewPhoto = {
  id: string;
  review_id: string;
  status: "pending" | "approved" | "rejected";
  publicly_visible: boolean;
  public_url: string | null;
  moderation_reason: string;
  revision: number;
  moderated_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReviewLookupResponse = {
  order_id: string;
  restaurant_id: string;
  eligible: boolean;
  review: OrderReview | null;
};

type ReviewPhotoResponse = {
  review_id: string;
  photo: OrderReviewPhoto | null;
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

function resolvePhotoError(err: unknown, en: boolean): string {
  if (err instanceof RequestError) {
    if (en && typeof err.data?.message === "string" && err.data.message.trim()) {
      return err.data.message;
    }
    if (err.message === "missing_photo") {
      return en
        ? "Select a JPEG, PNG, or WebP photo to upload."
        : "اختر صورة بصيغة JPEG أو PNG أو WebP لرفعها.";
    }
    if (err.message === "photo_too_large" || err.message === "too_large" || err.status === 413) {
      return en ? "Photo must be 5 MB or smaller." : "يجب ألا يتجاوز حجم الصورة 5 ميغابايت.";
    }
    if (err.message === "unsupported_media_type") {
      return en ? "Upload a JPEG, PNG, or WebP image." : "ارفع صورة بصيغة JPEG أو PNG أو WebP.";
    }
    if (err.message === "invalid_photo") {
      return en
        ? "Upload a valid non-animated JPEG, PNG, or WebP image up to 5 MB and 12 MP."
        : "ارفع صورة صالحة غير متحركة بصيغة JPEG أو PNG أو WebP حتى 5 ميغابايت و12 ميغابكسل.";
    }
    if (err.message === "order_not_delivered") {
      return en
        ? "Only delivered orders can include review photos."
        : "يمكن إضافة صور للتقييمات على الطلبات الموصّلة فقط.";
    }
    if (err.status === 401 || err.status === 403) {
      return en
        ? "Please sign in again to upload a review photo."
        : "يرجى تسجيل الدخول مجددًا لرفع صورة التقييم.";
    }
    if (err.status === 404) {
      return en ? "Review not found." : "التقييم غير موجود.";
    }
  }
  return en
    ? "Could not upload your photo right now. Please try again."
    : "تعذّر رفع الصورة حاليًا. يرجى المحاولة مرة أخرى.";
}

function photoStatusLabel(photo: OrderReviewPhoto | null, en: boolean): string {
  if (!photo) {
    return en ? "No photo attached." : "لا توجد صورة مرفقة.";
  }
  if (photo.status === "pending") {
    return en
      ? "Photo pending review — not visible publicly yet."
      : "الصورة قيد المراجعة — غير ظاهرة للعامة بعد.";
  }
  if (photo.status === "approved") {
    if (photo.publicly_visible) {
      return en
        ? "Photo approved — available for public display."
        : "تمت الموافقة على الصورة — متاحة للعرض العام.";
    }
    return en
      ? "Photo approved — currently unavailable for public display."
      : "تمت الموافقة على الصورة — غير متاحة حاليًا للعرض العام.";
  }
  return en
    ? "Photo not approved — not displayed publicly."
    : "لم تتم الموافقة على الصورة — لا تُعرض للعامة.";
}

export function OrderReviewSection({ order, locale }: OrderReviewSectionProps) {
  const en = locale === "en";
  const headingId = useId();
  const radioName = useId();
  const textId = useId();
  const draftPhotoId = useId();
  const photoHeadingId = useId();
  const photoInputId = useId();

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [eligible, setEligible] = useState(false);
  const [review, setReview] = useState<OrderReview | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState(false);

  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [draftPhotoFile, setDraftPhotoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [photo, setPhoto] = useState<OrderReviewPhoto | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoLoadFailed, setPhotoLoadFailed] = useState(false);
  const [photoReloadTick, setPhotoReloadTick] = useState(0);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const skipPhotoFetchRef = useRef<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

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

  const reviewId = review?.id ?? null;

  useEffect(() => {
    if (!reviewId) return;
    if (skipPhotoFetchRef.current === reviewId) {
      skipPhotoFetchRef.current = null;
      return;
    }
    let active = true;
    setPhotoLoading(true);
    setPhotoLoadFailed(false);
    api<ReviewPhotoResponse>(`account/reviews/photo?review=${encodeURIComponent(reviewId)}`)
      .then(result => {
        if (!active) return;
        setPhoto(result.photo);
        setPhotoLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setPhotoLoadFailed(true);
      })
      .finally(() => {
        if (active) setPhotoLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reviewId, photoReloadTick]);

  const uploadPhoto = async (targetReviewId: string, file: File) => {
    setPhotoUploading(true);
    setPhotoError(null);
    setPhotoNotice(null);
    const form = new FormData();
    form.set("review_id", targetReviewId);
    form.set("photo", file);
    try {
      const result = await api<{ photo: OrderReviewPhoto }>("account/reviews/photo", form);
      setPhoto(result.photo);
      setPhotoLoadFailed(false);
      setSelectedPhoto(null);
      if (photoInputRef.current) photoInputRef.current.value = "";
      setPhotoNotice(
        result.photo.status === "approved" && result.photo.publicly_visible
          ? en
            ? "Photo is already approved for display."
            : "تمت الموافقة على الصورة للعرض بالفعل."
          : result.photo.status === "rejected"
            ? en
              ? "This photo was previously not approved. Upload a different photo to resubmit."
              : "لم تتم الموافقة على هذه الصورة مسبقًا. ارفع صورة مختلفة لإعادة الإرسال."
            : en
              ? "Photo saved and pending review."
              : "تم حفظ الصورة وهي قيد المراجعة.",
      );
    } catch (err) {
      setPhotoError(resolvePhotoError(err, en));
    } finally {
      setPhotoUploading(false);
    }
  };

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
    const pendingFile = draftPhotoFile;
    let savedReview: OrderReview | null = null;
    try {
      const result = await api<{ review: OrderReview }>("account/reviews", {
        order_id: order.id,
        rating,
        ...(trimmed ? { text: trimmed } : {}),
      });
      savedReview = result.review;
      setDuplicateNotice(false);
    } catch (err) {
      if (err instanceof RequestError && err.status === 409 && err.message === "review_exists") {
        const existing = parseReview(err.data);
        if (existing) {
          savedReview = existing;
          setDuplicateNotice(true);
        } else {
          handleRetry();
          return;
        }
      } else {
        setSubmitError(resolveSubmitError(err, en));
        return;
      }
    } finally {
      setSubmitting(false);
    }

    if (savedReview) {
      if (pendingFile) skipPhotoFetchRef.current = savedReview.id;
      setReview(savedReview);
      setEligible(false);
      setDraftPhotoFile(null);
      if (pendingFile) {
        await uploadPhoto(savedReview.id, pendingFile);
      }
    }
  };

  const handlePhotoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!review) return;
    if (!selectedPhoto) {
      setPhotoError(
        en
          ? "Select a JPEG, PNG, or WebP photo to upload."
          : "اختر صورة بصيغة JPEG أو PNG أو WebP لرفعها.",
      );
      return;
    }
    await uploadPhoto(review.id, selectedPhoto);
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

        <div className={reviewStyles.photoSection} aria-labelledby={photoHeadingId}>
          <h3 id={photoHeadingId} className={reviewStyles.photoHeading}>
            {en ? "Review photo" : "صورة التقييم"}
          </h3>

          {photoLoading && !photo ? (
            <p className={styles.meta}>{en ? "Loading photo status…" : "جارٍ تحميل حالة الصورة…"}</p>
          ) : photoLoadFailed && !photo ? (
            <>
              <p role="alert" className={reviewStyles.error}>
                {en ? "Could not load photo status." : "تعذّر تحميل حالة الصورة."}
              </p>
              <div>
                <button
                  type="button"
                  className={styles.iconButton}
                  onClick={() => setPhotoReloadTick(tick => tick + 1)}
                >
                  {en ? "Retry" : "إعادة المحاولة"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p role="status" className={styles.meta}>
                {photoStatusLabel(photo, en)}
              </p>
              {photo?.status === "rejected" && photo.moderation_reason && (
                <p className={styles.meta}>
                  <strong>{en ? "Reason: " : "السبب: "}</strong>
                  {photo.moderation_reason}
                </p>
              )}
              {photo?.publicly_visible && photo.public_url && (
                <Image
                  key={`${photo.id}-${photo.revision}`}
                  unoptimized
                  src={photo.public_url}
                  width={160}
                  height={160}
                  alt={en ? "Approved review photo" : "صورة التقييم المعتمدة"}
                  className={reviewStyles.photoPreview}
                />
              )}
            </>
          )}

          {photoNotice && (
            <p role="status" className={styles.meta}>
              {photoNotice}
            </p>
          )}

          <form className={reviewStyles.form} onSubmit={handlePhotoSubmit} noValidate>
            <label htmlFor={photoInputId} className={reviewStyles.legend}>
              {photo
                ? en
                  ? "Replace photo"
                  : "استبدال الصورة"
                : en
                  ? "Add photo (optional)"
                  : "إضافة صورة (اختيارية)"}
            </label>
            <input
              ref={photoInputRef}
              id={photoInputId}
              className={reviewStyles.photoInput}
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp"
              disabled={photoUploading}
              onChange={event => {
                const file = event.target.files?.[0] ?? null;
                setSelectedPhoto(file);
                if (photoError) setPhotoError(null);
                if (photoNotice) setPhotoNotice(null);
              }}
            />
            <p className={styles.meta}>
              {en
                ? "JPEG, PNG, or WebP up to 5 MB and 12 MP. Photos are reviewed before public display."
                : "JPEG أو PNG أو WebP حتى 5 ميغابايت و12 ميغابكسل. تُراجع الصور قبل العرض العام."}
            </p>

            {photoError && (
              <p role="alert" className={reviewStyles.error}>
                {photoError}
              </p>
            )}

            <div className={reviewStyles.photoActions}>
              <button type="submit" className={styles.iconButton} disabled={photoUploading}>
                {photoUploading
                  ? en
                    ? "Uploading…"
                    : "جارٍ الرفع…"
                  : en
                    ? "Upload photo"
                    : "رفع الصورة"}
              </button>
              {photo?.status === "pending" && (
                <button
                  type="button"
                  className={styles.iconButton}
                  disabled={photoLoading || photoUploading}
                  onClick={() => setPhotoReloadTick(tick => tick + 1)}
                >
                  {en ? "Refresh photo status" : "تحديث حالة الصورة"}
                </button>
              )}
            </div>
          </form>
        </div>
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

        <label htmlFor={draftPhotoId} className={reviewStyles.legend}>
          {en ? "Photo (optional)" : "صورة (اختيارية)"}
        </label>
        <input
          id={draftPhotoId}
          className={reviewStyles.photoInput}
          type="file"
          name="photo"
          accept="image/jpeg,image/png,image/webp"
          disabled={submitting}
          onChange={event => {
            setDraftPhotoFile(event.target.files?.[0] ?? null);
          }}
        />
        <p className={styles.meta}>
          {en
            ? "JPEG, PNG, or WebP up to 5 MB and 12 MP. Photos are reviewed before public display."
            : "JPEG أو PNG أو WebP حتى 5 ميغابايت و12 ميغابكسل. تُراجع الصور قبل العرض العام."}
        </p>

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

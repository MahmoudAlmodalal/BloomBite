"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, replaceSession, RequestError, type Grant, type Session } from "./api";
import styles from "./owner-reviews.module.css";

const MAX_REPLY_LENGTH = 1000;

export type OwnerReviewReply = {
  id: string;
  review_id: string;
  restaurant_id: string;
  restaurant_name: { ar: string; en: string };
  text: string;
  created_at: string;
  updated_at: string;
};

export type OwnerReview = {
  id: string;
  rating: number;
  text: string;
  published_at: string | null;
  created_at: string;
  reply: OwnerReviewReply | null;
};

type OwnerReviewsPayload = {
  restaurant: {
    id: string;
    slug: string;
    name: { ar: string; en: string };
  };
  reviews: OwnerReview[];
};

function formatDate(value: string, en: boolean): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(en ? "en-US" : "ar", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

function localizedName(name: { ar: string; en: string }, en: boolean): string {
  return (en ? name.en || name.ar : name.ar || name.en).trim();
}

function isReply(value: unknown): value is OwnerReviewReply {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const restName = candidate.restaurant_name as Record<string, unknown> | undefined;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.review_id === "string" &&
    typeof candidate.restaurant_id === "string" &&
    typeof candidate.text === "string" &&
    typeof candidate.created_at === "string" &&
    typeof candidate.updated_at === "string" &&
    typeof restName === "object" &&
    restName !== null &&
    typeof restName.ar === "string" &&
    typeof restName.en === "string"
  );
}

export function OwnerReviews({ user, grant }: { user: Session; grant: Grant }) {
  const en = user.language === "en";
  const isOwner = grant.role === "restaurant" && grant.member_role === "owner";
  const [data, setData] = useState<OwnerReviewsPayload>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOwner) return;
    let active = true;
    api<OwnerReviewsPayload>(`workspace/reviews?grant_id=${grant.id}`, undefined, user.id)
      .then(result => {
        if (!active) return;
        setFailed(false);
        setData(result);
        setBannerError("");
      })
      .catch(error => {
        if (!active) return;
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          replaceSession("/sign-in");
          return;
        }
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [isOwner, grant.id, user.id, revision]);

  if (!isOwner) return null;

  function applyReply(reviewId: string, reply: OwnerReviewReply, notice: string) {
    setData(current =>
      current
        ? {
            ...current,
            reviews: current.reviews.map(item =>
              item.id === reviewId ? { ...item, reply } : item,
            ),
          }
        : current,
    );
    setDrafts(current => {
      const next = { ...current };
      delete next[reviewId];
      return next;
    });
    setFieldErrors(current => {
      const next = { ...current };
      delete next[reviewId];
      return next;
    });
    setNotices(current => ({ ...current, [reviewId]: notice }));
  }

  async function submit(event: FormEvent<HTMLFormElement>, review: OwnerReview) {
    event.preventDefault();
    if (submittingId !== null) return;
    const text = (drafts[review.id] ?? "").trim();
    if (!text) {
      setFieldErrors(current => ({
        ...current,
        [review.id]: en ? "Enter a reply before posting." : "أدخل نص الرد قبل الإرسال.",
      }));
      return;
    }
    setSubmittingId(review.id);
    setBannerError("");
    setFieldErrors(current => {
      const next = { ...current };
      delete next[review.id];
      return next;
    });
    setNotices(current => {
      const next = { ...current };
      delete next[review.id];
      return next;
    });
    try {
      const result = await api<{ reply: OwnerReviewReply }>(
        "workspace/review-replies",
        { grant_id: grant.id, review_id: review.id, text },
        user.id,
      );
      applyReply(
        review.id,
        result.reply,
        en ? "Reply published." : "تم نشر الرد.",
      );
    } catch (error) {
      if (error instanceof RequestError) {
        if (error.status === 401 || error.status === 403) {
          replaceSession("/sign-in");
          return;
        }
        if (
          error.status === 409 &&
          error.message === "reply_exists" &&
          isReply(error.data?.reply)
        ) {
          applyReply(
            review.id,
            error.data.reply,
            en
              ? "A reply is already published for this review."
              : "تم نشر رد لهذا التقييم بالفعل.",
          );
          return;
        }
        if (error.status === 404) {
          setData(current =>
            current
              ? {
                  ...current,
                  reviews: current.reviews.filter(item => item.id !== review.id),
                }
              : current,
          );
          setBannerError(
            en ? "This review is no longer published." : "لم يعد هذا التقييم منشورًا.",
          );
          return;
        }
        const message =
          error.message === "invalid_text"
            ? en
              ? "Enter a reply between 1 and 1000 characters."
              : "أدخل ردًا بين ١ و١٠٠٠ حرف."
            : error.message === "retry"
              ? en
                ? "Another update occurred. Try posting again."
                : "حدث تحديث آخر. حاول الإرسال مجددًا."
              : en
                ? "Could not publish your reply. Try again."
                : "تعذر نشر الرد. حاول مجددًا.";
        setFieldErrors(current => ({ ...current, [review.id]: message }));
      } else {
        setFieldErrors(current => ({
          ...current,
          [review.id]: en
            ? "Connection failed. Keep your text and try again."
            : "تعذر الاتصال. احتفظ بالنص وحاول مجددًا.",
        }));
      }
    } finally {
      setSubmittingId(null);
    }
  }

  const title = en ? "Customer reviews" : "تقييمات العملاء";

  return (
    <section className={styles.section} aria-label={title} data-owner-reviews="">
      <div className={styles.header}>
        <h2>{title}</h2>
        <button
          type="button"
          className={styles.refresh}
          onClick={() => {
            setFailed(false);
            setRevision(value => value + 1);
          }}
        >
          {en ? "Refresh reviews" : "تحديث التقييمات"}
        </button>
      </div>

      {bannerError && (
        <p role="alert" className={styles.error}>
          {bannerError}
        </p>
      )}

      {failed ? (
        <p role="alert" className={styles.error}>
          {en ? "Could not load reviews. Try again." : "تعذر تحميل التقييمات. حاول مجددًا."}
        </p>
      ) : !data ? (
        <p role="status">{en ? "Loading reviews…" : "جارٍ تحميل التقييمات…"}</p>
      ) : data.reviews.length === 0 ? (
        <p className={styles.empty}>
          {en ? "No published reviews yet." : "لا توجد تقييمات منشورة بعد."}
        </p>
      ) : (
        <ul className={styles.list}>
          {data.reviews.map(review => {
            const draft = drafts[review.id] ?? "";
            const err = fieldErrors[review.id];
            const notice = notices[review.id];
            const busy = submittingId === review.id;
            return (
              <li
                key={review.id}
                className={styles.card}
                data-owner-review-id={review.id}
                data-review-rating={review.rating}
              >
                <div className={styles.meta}>
                  <span className={styles.stars} aria-hidden="true">
                    {"★".repeat(review.rating)}
                    {"☆".repeat(5 - review.rating)}
                  </span>
                  <span className={styles.srOnly}>
                    {en
                      ? `${review.rating} out of 5 stars`
                      : `${review.rating} من 5 نجوم`}
                  </span>
                  <time
                    className={styles.date}
                    dateTime={review.published_at ?? review.created_at}
                  >
                    {formatDate(review.published_at ?? review.created_at, en)}
                  </time>
                </div>

                {review.text ? (
                  <p dir="auto" className={styles.customerText}>
                    {review.text}
                  </p>
                ) : (
                  <p className={styles.noText}>
                    {en ? "Rated without written feedback." : "تقييم بدون نص."}
                  </p>
                )}

                {notice && (
                  <p role="status" className={styles.notice}>
                    {notice}
                  </p>
                )}

                {review.reply ? (
                  <div className={styles.reply} data-review-reply="">
                    <div className={styles.replyHeader}>
                      <strong>
                        {en
                          ? `Reply from ${localizedName(review.reply.restaurant_name, true)}`
                          : `رد من ${localizedName(review.reply.restaurant_name, false)}`}
                      </strong>
                      <time
                        className={styles.date}
                        dateTime={review.reply.created_at}
                      >
                        {formatDate(review.reply.created_at, en)}
                      </time>
                    </div>
                    <p dir="auto" className={styles.replyText}>
                      {review.reply.text}
                    </p>
                  </div>
                ) : (
                  <form
                    className={styles.form}
                    method="post"
                    noValidate
                    onSubmit={event => void submit(event, review)}
                  >
                    <label>
                      {en ? "Your reply" : "ردك"}
                      <textarea
                        name="reply"
                        dir="auto"
                        rows={3}
                        maxLength={MAX_REPLY_LENGTH}
                        value={draft}
                        disabled={busy}
                        onChange={event => {
                          const value = event.target.value;
                          setDrafts(current => ({ ...current, [review.id]: value }));
                          if (err) {
                            setFieldErrors(current => {
                              const next = { ...current };
                              delete next[review.id];
                              return next;
                            });
                          }
                        }}
                      />
                    </label>
                    {err && (
                      <p role="alert" className={styles.error}>
                        {err}
                      </p>
                    )}
                    <div className={styles.actions}>
                      <span className={styles.counter} dir="ltr">
                        {draft.length}/{MAX_REPLY_LENGTH}
                      </span>
                      <button
                        type="submit"
                        className={styles.submit}
                        disabled={busy || submittingId !== null}
                      >
                        {busy
                          ? en
                            ? "Posting…"
                            : "جارٍ الإرسال…"
                          : en
                            ? "Post reply"
                            : "إرسال الرد"}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

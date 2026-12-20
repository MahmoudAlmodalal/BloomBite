"use client";

import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { ReportReviewButton } from "@/components/reports/report-review-button";
import { useEffect, useState } from "react";
import {
  fetchPublicReviews,
  formatRating,
  parseStarRating,
  type PublicReviewsPage,
} from "@/lib/reviews";
import styles from "./restaurant-reviews.module.css";

const STARS = [5, 4, 3, 2, 1] as const;

type Props = {
  slug: string;
  lang: "ar" | "en";
};

type FetchResult =
  | { status: "ok"; data: PublicReviewsPage }
  | { status: "missing" | "failed" };

type RequestState = {
  key: string;
  result: FetchResult;
};

function formatDate(value: string, lang: "ar" | "en"): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ar", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

function starLabel(star: number, en: boolean): string {
  if (en) return `${star} ${star === 1 ? "star" : "stars"}`;
  if (star === 1) return "نجمة واحدة";
  if (star === 2) return "نجمتان";
  return `${star} نجوم`;
}

function emptyFilterMessage(star: number, en: boolean): string {
  if (en) return `No ${star}-star reviews yet.`;
  if (star === 1) return "لا توجد تقييمات بنجمة واحدة بعد.";
  if (star === 2) return "لا توجد تقييمات بنجمتين بعد.";
  return `لا توجد تقييمات بـ ${star} نجوم بعد.`;
}

function reviewCountLabel(count: number, en: boolean): string {
  if (en) return `${count} ${count === 1 ? "review" : "reviews"}`;
  return `${count} ${count === 1 ? "تقييم" : "تقييمات"}`;
}

export function RestaurantReviews({ slug, lang }: Props) {
  const en = lang === "en";
  const searchParams = useSearchParams();
  const [selectedRating, setSelectedRating] = useState<number | null>(() =>
    parseStarRating(searchParams.get("rating")),
  );
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RequestState | null>(null);
  const requestKey = `${slug}:${selectedRating ?? "all"}:${attempt}`;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchPublicReviews({ slug, rating: selectedRating }, controller.signal).then(result => {
      if (active) setState({ key: requestKey, result });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [slug, selectedRating, requestKey]);

  function selectStar(star: number | null) {
    setSelectedRating(star);
    const url = new URL(window.location.href);
    if (star === null) url.searchParams.delete("rating");
    else url.searchParams.set("rating", String(star));
    window.history.replaceState(null, "", url);
  }

  const loading = state === null || state.key !== requestKey;
  const current = state?.key === requestKey ? state.result : null;
  const lastOk = state?.result.status === "ok" ? state.result.data : null;
  const data = current?.status === "ok" ? current.data : (loading ? lastOk : null);
  const summary = data?.summary ?? null;

  return (
    <section
      className={styles.reviews}
      aria-label={en ? "Customer reviews" : "تقييمات العملاء"}
      aria-busy={loading}
      data-reviews-section
    >
      <div className={styles.heading}>
        <h2>{en ? "Customer reviews" : "تقييمات العملاء"}</h2>
      </div>

      {summary && (
        <div
          className={styles.summary}
          data-rating-summary
          data-rating-count={summary.count}
          data-rating-average={summary.average !== null ? formatRating(summary.average) : ""}
        >
          <div className={styles.score}>
            {summary.count > 0 && summary.average !== null ? (
              <>
                <span
                  className={styles.average}
                  aria-label={
                    en
                      ? `${formatRating(summary.average)} out of 5`
                      : `${formatRating(summary.average)} من 5`
                  }
                >
                  <span className={styles.star} aria-hidden="true">★</span>
                  <bdi dir="ltr">{formatRating(summary.average)}</bdi>
                </span>
                <p>{reviewCountLabel(summary.count, en)}</p>
              </>
            ) : (
              <>
                <strong data-rating-empty>{en ? "No ratings yet" : "لا توجد تقييمات بعد"}</strong>
                <p>{reviewCountLabel(0, en)}</p>
              </>
            )}
          </div>
          <ul className={styles.distribution} aria-label={en ? "Rating distribution" : "توزيع التقييمات"}>
            {STARS.map(star => {
              const starCount = summary.distribution[String(star) as "1" | "2" | "3" | "4" | "5"];
              const percent = summary.count > 0 ? Math.round((starCount / summary.count) * 100) : 0;
              return (
                <li key={star} className={styles.barRow}>
                  <span>
                    <bdi dir="ltr">{star} ★</bdi>
                  </span>
                  <span className={styles.track} aria-hidden="true">
                    <span className={styles.fill} style={{ width: `${percent}%` }} />
                  </span>
                  <span className={styles.barCount}>{starCount}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div
        className={styles.filters}
        role="group"
        aria-label={en ? "Filter reviews by rating" : "تصفية التقييمات حسب النجوم"}
      >
        <button
          type="button"
          data-star-filter="all"
          aria-pressed={selectedRating === null}
          onClick={() => selectStar(null)}
        >
          {en ? "All ratings" : "كل التقييمات"}
          {summary ? ` (${summary.count})` : ""}
        </button>
        {STARS.map(star => {
          const count = summary?.distribution[String(star) as "1" | "2" | "3" | "4" | "5"];
          const label = starLabel(star, en);
          return (
            <button
              type="button"
              key={star}
              data-star-filter={star}
              aria-pressed={selectedRating === star}
              onClick={() => selectStar(star)}
            >
              {label}
              {count !== undefined ? ` (${count})` : ""}
            </button>
          );
        })}
      </div>

      {loading && !data ? (
        <p role="status">{en ? "Loading reviews…" : "جارٍ تحميل التقييمات…"}</p>
      ) : current?.status === "missing" ? (
        <p role="status">{en ? "Reviews unavailable" : "التقييمات غير متاحة"}</p>
      ) : current?.status === "failed" ? (
        <div className={styles.empty}>
          <p role="alert">
            {en ? "Reviews are currently unavailable." : "تعذر تحميل التقييمات حاليًا."}
          </p>
          <button
            type="button"
            className={styles.action}
            onClick={() => setAttempt(value => value + 1)}
          >
            {en ? "Retry" : "حاول مجددًا"}
          </button>
        </div>
      ) : current?.status === "ok" && current.data.reviews.length === 0 ? (
        <div className={styles.empty} role="status" data-reviews-empty>
          <p className={styles.emptyText}>
            {selectedRating !== null
              ? emptyFilterMessage(selectedRating, en)
              : en
                ? "No published reviews yet."
                : "لا توجد تقييمات منشورة بعد."}
          </p>
          {selectedRating !== null && (
            <button type="button" className={styles.action} onClick={() => selectStar(null)}>
              {en ? "Show all reviews" : "عرض كل التقييمات"}
            </button>
          )}
        </div>
      ) : (
        data && (
          <ul className={styles.list} data-reviews-list>
            {data.reviews.map(review => (
              <li
                key={review.id}
                className={styles.item}
                data-review-id={review.id}
                data-review-rating={review.rating}
              >
                <div className={styles.meta}>
                  <span className={styles.stars} aria-hidden="true">
                    {"★".repeat(review.rating)}
                    {"☆".repeat(5 - review.rating)}
                  </span>
                  <span className="sr-only">
                    {en
                      ? `${review.rating} out of 5 stars`
                      : `${review.rating} من 5 نجوم`}
                  </span>
                  <time
                    className={styles.date}
                    dateTime={review.published_at ?? review.created_at}
                  >
                    {formatDate(review.published_at ?? review.created_at, lang)}
                  </time>
                </div>
                {review.text ? (
                  <p dir="auto">{review.text}</p>
                ) : (
                  <p className={styles.noText}>
                    {en ? "Rated without written feedback." : "تقييم بدون نص."}
                  </p>
                )}
                {review.has_photo && (
                  <Image unoptimized width={160} height={160} style={{ objectFit: "contain" }}
                    src={`/api/v1/account/review-photo?review=${review.id}`}
                    alt={en ? "Approved review photo" : "صورة التقييم المعتمدة"} />
                )}
                {review.reply && (
                  <blockquote>
                    <strong>{en ? "Reply from " : "رد من "}{data.restaurant.name[lang]}</strong>
                    <p dir="auto">{review.reply}</p>
                  </blockquote>
                )}
                <ReportReviewButton reviewId={review.id} lang={lang} />
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

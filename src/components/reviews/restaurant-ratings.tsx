"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { fetchPublicRatings, formatRating, type RatingSummary } from "@/lib/reviews";
import styles from "./restaurant-ratings.module.css";

type RatingsLookup = {
  byId: Map<string, RatingSummary>;
  bySlug: Map<string, RatingSummary>;
};

const RatingsContext = createContext<RatingsLookup | null>(null);

export function RestaurantRatingsProvider({ children }: { children: ReactNode }) {
  const [lookup, setLookup] = useState<RatingsLookup | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchPublicRatings(controller.signal).then(result => {
      if (!active || result.status !== "ok") return;
      const byId = new Map<string, RatingSummary>();
      const bySlug = new Map<string, RatingSummary>();
      for (const summary of result.data) {
        byId.set(summary.restaurant_id.toLowerCase(), summary);
        bySlug.set(summary.slug, summary);
      }
      setLookup({ byId, bySlug });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return <RatingsContext.Provider value={lookup}>{children}</RatingsContext.Provider>;
}

type BadgeProps = {
  restaurantId: string;
  slug: string;
  locale: "ar" | "en";
};

export function RestaurantRatingBadge({ restaurantId, slug, locale }: BadgeProps) {
  const lookup = useContext(RatingsContext);
  if (!lookup) return null;
  const summary = lookup.byId.get(restaurantId.toLowerCase()) ?? lookup.bySlug.get(slug);
  if (!summary) return null;
  const en = locale === "en";
  if (summary.count === 0 || summary.average === null) {
    return (
      <span className={`${styles.rating} ${styles.empty}`} data-rating-count="0">
        {en ? "No ratings yet" : "لا توجد تقييمات بعد"}
      </span>
    );
  }
  const avg = formatRating(summary.average);
  const label = en
    ? `${avg} out of 5 from ${summary.count} ${summary.count === 1 ? "review" : "reviews"}`
    : `${avg} من 5 من ${summary.count} ${summary.count === 1 ? "تقييم" : "تقييمات"}`;
  return (
    <span
      className={styles.rating}
      data-rating-count={summary.count}
      data-rating-average={avg}
      aria-label={label}
    >
      <span className={styles.star} aria-hidden="true">★</span>
      <bdi dir="ltr">{avg}</bdi>
      <span className={styles.count}>({summary.count})</span>
    </span>
  );
}

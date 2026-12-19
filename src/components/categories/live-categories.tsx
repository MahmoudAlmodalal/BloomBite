"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import { useDestination } from "@/components/delivery/destination";
import { categoryHref, decodeCategories, type MarketplaceCategory } from "@/lib/categories";
import type { DiscoveryItem } from "@/lib/discovery";
import styles from "./live-categories.module.css";

type Props = {
  locale: "ar" | "en";
  root: string;
  selectedSlug?: string;
};

type FetchState =
  | { status: "loading"; key: string }
  | { status: "error"; key: string }
  | { status: "ok"; key: string; categories: MarketplaceCategory[] };

function ListingCard({ item, locale, root }: { item: DiscoveryItem; locale: "ar" | "en"; root: string }) {
  const en = locale === "en";
  const href = item.type === "restaurant"
    ? `${root}/restaurants/${item.slug}`
    : `${root}/restaurants/${item.restaurant.slug}?dish=${item.id}`;
  const restaurantName = item.type === "product" ? item.restaurant.name[locale] : null;
  const statuses = [
    !item.availability.open && (en ? "Closed" : "مغلق"),
    item.availability.paused && (en ? "Ordering paused" : "الطلبات متوقفة"),
    item.type === "product" && !item.availability.in_stock && (en ? "Sold out" : "نفد المخزون"),
  ].filter((label): label is string => Boolean(label));

  return (
    <li>
      <Link href={href} prefetch={false} className={styles.card}>
        <div className={styles.thumb}>
          <CatalogImage src={item.image_url} alt="" className={styles.image} />
        </div>
        <div className={styles.copy}>
          {restaurantName && <small>{restaurantName}</small>}
          <strong>{item.name[locale]}</strong>
          <p>{item.description[locale]}</p>
          {item.type === "product" && (
            <bdi className={styles.price} dir="ltr">
              {item.price.amount} {item.price.currency}
            </bdi>
          )}
          {statuses.length > 0 && (
            <div className={styles.badges}>
              {statuses.map((status) => (
                <span key={status} className={styles.badge}>{status}</span>
              ))}
            </div>
          )}
        </div>
      </Link>
    </li>
  );
}

export function LiveCategories({ locale, root, selectedSlug }: Props) {
  const en = locale === "en";
  const { selection, loading: destinationLoading } = useDestination();
  const latitude = selection?.latitude ?? "";
  const longitude = selection?.longitude ?? "";
  const requestKey = `${latitude},${longitude}`;
  const [state, setState] = useState<FetchState>({ status: "loading", key: "" });

  useEffect(() => {
    if (destinationLoading) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (latitude && longitude) {
      params.set("latitude", latitude);
      params.set("longitude", longitude);
    }
    fetch(`/api/discovery/categories${params.size ? `?${params}` : ""}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("categories_unavailable");
        const categories = decodeCategories(await response.json());
        if (!categories) throw new Error("invalid_categories");
        return categories;
      })
      .then((categories) => {
        if (controller.signal.aborted) return;
        setState({ status: "ok", key: requestKey, categories });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setState({ status: "error", key: requestKey });
      });
    return () => controller.abort();
  }, [destinationLoading, latitude, longitude, requestKey]);

  const current = state.key === requestKey ? state : { status: "loading" as const, key: requestKey };
  if (destinationLoading || current.status === "loading") {
    return (
      <section className={styles.section} aria-live="polite">
        <div className={styles.message}>{en ? "Loading categories..." : "جاري تحميل الأصناف..."}</div>
      </section>
    );
  }
  if (current.status === "error") {
    return (
      <section className={styles.section} aria-live="polite">
        <div className={styles.message}>
          {en ? "Categories are currently unavailable." : "الأصناف غير متوفرة حالياً."}
        </div>
      </section>
    );
  }
  if (current.categories.length === 0) {
    return (
      <section className={styles.section} aria-live="polite">
        <div className={styles.message}>
          {en ? "No categories have available listings for this area." : "لا توجد أصناف بها عروض متاحة لهذه المنطقة."}
        </div>
      </section>
    );
  }

  const active = (selectedSlug
    ? current.categories.find((category) => category.slug === selectedSlug)
    : undefined) ?? current.categories[0];

  return (
    <section className={styles.section} aria-label={en ? "Marketplace categories" : "أصناف السوق"}>
      <ul className={styles.chips}>
        {current.categories.map((category) => {
          const isCurrent = category.slug === active.slug;
          return (
            <li key={category.id}>
              <Link
                href={categoryHref(root, category.slug)}
                prefetch={false}
                className={`${styles.chip} ${isCurrent ? styles.chipActive : ""}`}
                aria-current={isCurrent ? "true" : undefined}
              >
                <span>{category.name[locale]}</span>
                <span className={styles.chipCount}>{category.item_count}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <h2>{active.name[locale]}</h2>
      <ul className={styles.list}>
        {active.items.map((item) => (
          <ListingCard key={`${item.type}:${item.id}`} item={item} locale={locale} root={root} />
        ))}
      </ul>
    </section>
  );
}

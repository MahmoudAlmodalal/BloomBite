"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useDestination } from "@/components/delivery/destination";
import { categoryHref, decodeCategories, type MarketplaceCategory } from "@/lib/categories";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

const fallbackPhoto = "/bloombite/home/category-pizza.png";

export function CategoryStrip({ root = "", locale = "ar" }: { root?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const title = en ? "Categories" : "الأصناف";
  const all = en ? "See all categories" : "عرض كل الأصناف";
  const { selection, loading: destinationLoading } = useDestination();
  const latitude = selection?.latitude ?? "";
  const longitude = selection?.longitude ?? "";
  const [categories, setCategories] = useState<MarketplaceCategory[] | null>(null);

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
        if (!response.ok) return null;
        return decodeCategories(await response.json());
      })
      .then((items) => {
        if (!controller.signal.aborted) setCategories(items ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategories([]);
      });
    return () => controller.abort();
  }, [destinationLoading, latitude, longitude]);

  if (categories !== null && categories.length === 0) {
    return null;
  }

  return (
    <section className={styles.categories} aria-label={title} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitle}>
          <h2><HomeGlyph name="grid" />{title}</h2>
          <p>{en ? "Browse published listings by category" : "تصفّح العروض المنشورة حسب الصنف"}</p>
        </div>
        <Link className={styles.seeAll} href={`${root}/categories`}>{all}<HomeGlyph name="back" /></Link>
      </div>
      {categories && (
        <ul className={styles.categoryList}>
          {categories.map((category) => (
            <li key={category.id}>
              <Link className={styles.category} href={categoryHref(root, category.slug)} prefetch={false}>
                <Image
                  src={category.image_url ?? fallbackPhoto}
                  width={58}
                  height={58}
                  alt=""
                  unoptimized={Boolean(category.image_url)}
                />
                <span>{category.name[locale]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantBack({ fallback, locale = "ar" }: { fallback: string; locale?: "ar" | "en" }) {
  const from = useSearchParams().get("from");
  const prefix = locale === "en" ? "/en" : "";
  const href = from === "categories" ? `${prefix}/categories` : from === "categories-empty" ? `${prefix}/categories?from=no-results` : from === "search" && prefix ? "/en/search" : fallback;
  return <Link className={styles.action} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}><RestaurantGlyph name="back" /></Link>;
}

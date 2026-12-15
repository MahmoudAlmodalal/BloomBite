"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantBack({ fallback, locale = "ar", dark = false }: { fallback: string; dark?: boolean; locale?: "ar" | "en" }) {
  const from = useSearchParams().get("from");
  const prefix = locale === "en" ? (dark ? "/en/dark" : "/en") : dark ? "/ar/dark" : "";
  const href = locale === "ar" && dark && from === "favorites" ? "/ar/dark/account/favorites" : from === "categories" ? `${prefix}/categories` : from === "categories-empty" ? `${prefix}/categories?from=no-results` : from === "search" && prefix ? `${prefix}/search` : fallback;
  return <Link className={styles.action} href={href} aria-label={locale === "en" ? "Back" : "رجوع"}><RestaurantGlyph dark={dark} locale={locale} name="back" /></Link>;
}

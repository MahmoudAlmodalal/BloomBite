"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RestaurantGlyph } from "./restaurant-glyph";
import styles from "./restaurant.module.css";

export function RestaurantBack({ fallback }: { fallback: string }) {
  const from = useSearchParams().get("from");
  const href = from === "categories" ? "/categories" : from === "categories-empty" ? "/categories?from=no-results" : fallback;
  return <Link className={styles.action} href={href} aria-label="رجوع"><RestaurantGlyph name="back" /></Link>;
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { addDemoQuickPick } from "@/lib/demo-cart";
import { quickPicks } from "@/lib/demo-quick-picks";
import type { AccountLocale, AccountTheme } from "./demo-account-page";
import page from "./demo-account-page.module.css";
import styles from "./demo-favorites.module.css";

export function FavoriteBurgerAction({ locale, theme, cartHref }: { locale: AccountLocale; theme: AccountTheme; cartHref: string }) {
  const [count, setCount] = useState<number>();
  const ar = locale === "ar";
  const add = ar ? "أضف إلى السلة" : "Add to cart";
  const name = quickPicks.burger.name[locale];
  return <div className={styles.quickAdd}>
    <button className={page.action} type="button" aria-label={`${add}: ${name}`} onClick={() => setCount(addDemoQuickPick("burger", locale, theme))}>{add}</button>
    <p role="status">{count === undefined ? "" : ar ? `تمت إضافة ${name} · السلة (${count})` : `${name} added · Cart (${count})`}</p>
    {count !== undefined && <Link href={cartHref}>{ar ? "عرض السلة" : "View cart"}</Link>}
  </div>;
}

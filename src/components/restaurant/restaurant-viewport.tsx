"use client";

import { useState, type ReactNode } from "react";
import styles from "./restaurant.module.css";

export function RestaurantViewport({ children, chrome, dock, locale, theme }: { children: ReactNode; chrome: ReactNode; dock: ReactNode; locale: "ar" | "en"; theme: "light" | "dark" }) {
  const [scrolled, setScrolled] = useState(false);
  return <div className={styles.screen} lang={locale} dir={locale === "en" ? "ltr" : "rtl"} data-theme={theme} data-scrolled={scrolled}>
    {chrome}
    <main className={styles.scroll} tabIndex={0} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 180)}>{children}</main>
    {dock}
  </div>;
}

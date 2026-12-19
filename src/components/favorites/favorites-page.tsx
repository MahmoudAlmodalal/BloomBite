"use client";

import Link from "next/link";
import { favoriteKey } from "@/lib/favorites";
import { useFavorites } from "./use-favorites";
import styles from "./favorites.module.css";

type Props = {
  locale: "ar" | "en";
  theme?: "light" | "dark";
};

function rootPrefix(locale: "ar" | "en", theme: "light" | "dark"): string {
  if (theme === "dark") return `/${locale}/dark`;
  return locale === "en" ? "/en" : "";
}

export function FavoritesPage({ locale, theme = "light" }: Props) {
  const en = locale === "en";
  const root = rootPrefix(locale, theme);
  const {
    loading,
    authenticated,
    items,
    error,
    busyKeys,
    failedWrites,
    refresh,
    remove,
    clearFailure,
  } = useFavorites();

  const signInHref = `${root}/sign-in?returnTo=${encodeURIComponent("/account/favorites")}`;

  return (
    <main
      className={styles.page}
      lang={locale}
      dir={en ? "ltr" : "rtl"}
      data-theme={theme}
    >
      <div className={styles.shell}>
        <header className={styles.header}>
          <div>
            <Link href={`${root}/account`}>{en ? "← Account" : "العودة للحساب →"}</Link>
            <h1>{en ? "Favorites" : "المفضلة"}</h1>
          </div>
          {authenticated && (
            <div className={styles.headerActions}>
              <button
                type="button"
                className={styles.button}
                disabled={loading}
                onClick={() => void refresh()}
              >
                {en ? "Refresh" : "تحديث"}
              </button>
            </div>
          )}
        </header>

        {loading && <p>{en ? "Loading favorites…" : "جارٍ تحميل المفضلة…"}</p>}

        {!loading && error && (
          <div className={styles.stateBox} role="alert">
            <span>{en ? "Could not load your favorites." : "تعذّر تحميل المفضلة."}</span>
            <button type="button" className={styles.button} onClick={() => void refresh()}>
              {en ? "Retry" : "إعادة المحاولة"}
            </button>
          </div>
        )}

        {!loading && !error && !authenticated && (
          <div className={styles.stateBox}>
            <span>
              {en
                ? "Sign in to view and sync your saved restaurants and dishes."
                : "سجّل الدخول لعرض ومزامنة المطاعم والأطباق المحفوظة."}
            </span>
            <Link className={styles.noticeLink} href={signInHref}>
              {en ? "Sign in" : "تسجيل الدخول"}
            </Link>
          </div>
        )}

        {!loading && !error && authenticated && items.length === 0 && (
          <div className={styles.stateBox}>
            <span>
              {en ? "No saved restaurants or dishes yet." : "لا توجد مطاعم أو أطباق محفوظة بعد."}
            </span>
            <Link className={styles.noticeLink} href={`${root}/search`}>
              {en ? "Explore restaurants" : "استكشف المطاعم"}
            </Link>
          </div>
        )}

        {!loading && !error && authenticated && items.length > 0 && (
          <ul className={styles.list}>
            {items.map((entry) => {
              const key = favoriteKey(entry.target_type, entry.target_id);
              const busy = Boolean(busyKeys[key]);
              const failure = failedWrites[key];
              const isRestaurant = entry.target_type === "restaurant";

              return (
                <li className={styles.card} key={key} data-favorite-key={key}>
                  <div className={styles.cardHeader}>
                    <div>
                      <span className={styles.badge}>
                        {isRestaurant
                          ? (en ? "Restaurant" : "مطعم")
                          : (en ? "Dish" : "طبق")}
                      </span>
                      {entry.available && entry.target ? (
                        <>
                          <h2 dir="auto">
                            <Link href={entry.target.type === "product"
                              ? `${root}/restaurants/${entry.target.restaurant.slug}?dish=${entry.target.id}`
                              : `${root}/restaurants/${entry.target.slug}`}>
                              {entry.target.name[locale]}
                            </Link>
                          </h2>
                          {entry.target.type === "product" && (
                            <p dir="auto">{entry.target.restaurant.name[locale]}</p>
                          )}
                          <p dir="auto">{entry.target.description[locale]}</p>
                          <div className={styles.meta}>
                            {entry.target.type === "product" && (
                              <bdi dir="ltr">
                                {entry.target.price.amount} {entry.target.price.currency}
                              </bdi>
                            )}
                            <span>
                              {entry.target.availability.paused
                                ? (en ? "Paused" : "متوقف مؤقتًا")
                                : entry.target.availability.open
                                  ? (en ? "Open" : "مفتوح")
                                  : (en ? "Closed" : "مغلق")}
                            </span>
                            {entry.target.type === "product" && !entry.target.availability.in_stock && (
                              <span>{en ? "Sold out" : "نفدت الكمية"}</span>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <h2>
                            {isRestaurant
                              ? (en ? "Unavailable restaurant" : "مطعم غير متوفر")
                              : (en ? "Unavailable dish" : "طبق غير متوفر")}
                          </h2>
                          <p>
                            {en
                              ? "This item is currently hidden or unavailable. You can still remove it."
                              : "هذا العنصر مخفي أو غير متوفر حاليًا. لا يزال بإمكانك إزالته."}
                          </p>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      className={`${styles.button} ${styles.removeButton}`}
                      disabled={busy}
                      onClick={() => void remove(entry.target_type, entry.target_id)}
                    >
                      {en ? "Remove" : "إزالة"}
                    </button>
                  </div>
                  {failure && (
                    <div className={styles.inlineError} role="alert">
                      <span>
                        {en
                          ? "Could not update favorite. Previous state restored."
                          : "تعذّر تحديث المفضلة. تمت استعادة الحالة السابقة."}
                      </span>
                      <button
                        type="button"
                        className={styles.noticeLink}
                        disabled={busy}
                        onClick={() => void remove(entry.target_type, entry.target_id)}
                      >
                        {en ? "Retry" : "إعادة المحاولة"}
                      </button>
                      <button
                        type="button"
                        className={styles.noticeDismiss}
                        onClick={() => clearFailure(entry.target_type, entry.target_id)}
                      >
                        {en ? "Dismiss" : "إغلاق"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}

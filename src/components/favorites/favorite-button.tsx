"use client";

import Link from "next/link";
import { useState } from "react";
import { favoriteKey, safeReturnTo, type FavoriteTargetType } from "@/lib/favorites";
import type { FavoriteFailure } from "./use-favorites";
import styles from "./favorites.module.css";

type FavoriteButtonProps = {
  targetType: FavoriteTargetType;
  targetId: string;
  label: string;
  en: boolean;
  root?: string;
  saved: boolean;
  authenticated: boolean;
  busy?: boolean;
  failure?: FavoriteFailure;
  returnTo?: string;
  onBeforeSignIn?: () => void;
  onToggle: (targetType: FavoriteTargetType, targetId: string) => Promise<"ok" | "unauthenticated" | "failed">;
  onClearFailure?: (targetType: FavoriteTargetType, targetId: string) => void;
  onRequireSignIn?: (returnTo: string) => void;
};

export function FavoriteButton({
  targetType,
  targetId,
  label,
  en,
  root = "",
  saved,
  authenticated,
  busy = false,
  failure,
  returnTo,
  onBeforeSignIn,
  onToggle,
  onClearFailure,
  onRequireSignIn,
}: FavoriteButtonProps) {
  const [promptSignIn, setPromptSignIn] = useState(false);
  const key = favoriteKey(targetType, targetId);
  const currentReturn = safeReturnTo(
    returnTo ?? (typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/account/favorites"),
  );
  const signInHref = `${root}/sign-in?returnTo=${encodeURIComponent(currentReturn)}`;

  async function handleClick() {
    if (!authenticated) {
      if (onRequireSignIn) onRequireSignIn(currentReturn);
      else setPromptSignIn(true);
      return;
    }
    setPromptSignIn(false);
    const result = await onToggle(targetType, targetId);
    if (result === "unauthenticated") {
      if (onRequireSignIn) onRequireSignIn(currentReturn);
      else setPromptSignIn(true);
    }
  }

  const ariaLabel = saved
    ? (en ? `Remove ${label} from favorites` : `إزالة ${label} من المفضلة`)
    : (en ? `Save ${label} to favorites` : `حفظ ${label} في المفضلة`);

  return (
    <div className={styles.saveWrap} data-favorite-key={key}>
      <button
        type="button"
        className={saved ? `${styles.saveButton} ${styles.saved}` : styles.saveButton}
        aria-pressed={saved}
        aria-label={ariaLabel}
        disabled={busy}
        onClick={() => void handleClick()}
      >
        <span aria-hidden="true">{saved ? "♥" : "♡"}</span>
        <span>{saved ? (en ? "Saved" : "محفوظ") : (en ? "Save" : "حفظ")}</span>
      </button>
      {promptSignIn && !authenticated && (
        <div className={styles.inlineNotice} role="status">
          <span>{en ? "Sign in to save favorites." : "سجّل الدخول لحفظ المفضلة."}</span>
          <Link className={styles.noticeLink} href={signInHref} onClick={onBeforeSignIn}>
            {en ? "Sign in" : "تسجيل الدخول"}
          </Link>
        </div>
      )}
      {failure && (
        <div className={styles.inlineError} role="alert">
          <span>{en ? "Could not update favorite. Previous state restored." : "تعذّر تحديث المفضلة. تمت استعادة الحالة السابقة."}</span>
          <button type="button" className={styles.noticeLink} disabled={busy} onClick={() => void onToggle(targetType, targetId)}>
            {en ? "Retry" : "إعادة المحاولة"}
          </button>
          {onClearFailure && (
            <button type="button" className={styles.noticeDismiss} onClick={() => onClearFailure(targetType, targetId)}>
              {en ? "Dismiss" : "إغلاق"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

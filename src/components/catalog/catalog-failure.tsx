"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import styles from "./catalog-failure.module.css";

type Props = {
  lang: "ar" | "en";
  homeHref: string;
  missing: boolean;
  dish?: boolean;
};

export function CatalogFailure({ lang, homeHref, missing, dish }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const ar = lang === "ar";

  return (
    <div className={styles.panel} role="alert">
      {missing ? (
        <>
          <p>{dish ? (ar ? "هذا الطبق غير متاح." : "This dish is unavailable.") :
            (ar ? "هذا المطعم غير متاح." : "This restaurant is unavailable.")}</p>
          <Link href={homeHref} prefetch={false}>
            {dish ? (ar ? "العودة إلى القائمة" : "Back to menu") :
              (ar ? "العودة إلى المطاعم" : "Back to restaurants")}
          </Link>
        </>
      ) : (
        <>
          <p>{ar ? "تعذّر تحميل البيانات. حاول مرة أخرى." : "Couldn’t load the catalog. Please try again."}</p>
          <button
            type="button"
            disabled={pending}
            onClick={() => startTransition(() => router.refresh())}
          >
            {pending ? (ar ? "جارٍ التحميل…" : "Loading…") : (ar ? "إعادة المحاولة" : "Retry")}
          </button>
        </>
      )}
    </div>
  );
}

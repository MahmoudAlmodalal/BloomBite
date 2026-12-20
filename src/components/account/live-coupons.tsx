"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  decodeCoupons,
  filterActiveCoupons,
  formatCouponExpiry,
  type CouponLocale,
  type PromotionCoupon,
} from "@/lib/coupons";
import page from "./demo-account-page.module.css";
import styles from "./demo-coupons.module.css";

type CopyFeedback = {
  code: string;
  kind: "success" | "failure" | "withdrawn";
};

export function LiveCoupons({ locale }: { locale: CouponLocale }) {
  const ar = locale === "ar";
  const [coupons, setCoupons] = useState<PromotionCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [checkingCode, setCheckingCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<CopyFeedback | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fetchSeq = useRef(0);

  const loadCoupons = useCallback(async (signal?: AbortSignal) => {
    const seq = ++fetchSeq.current;
    const decoded = await fetch(`/api/promotions/coupons?locale=${locale}`, {
      cache: "no-store",
      signal,
    }).then(async response => response.ok ? decodeCoupons(await response.json()) : null)
      .catch(() => null);
    if (signal?.aborted || seq !== fetchSeq.current) return;
    setError(decoded === null);
    setCoupons(decoded ? filterActiveCoupons(decoded) : []);
    setLoading(false);
  }, [locale]);

  useEffect(() => {
    const controller = new AbortController();
    void loadCoupons(controller.signal);
    return () => controller.abort();
  }, [loadCoupons]);

  async function copyOffer(coupon: PromotionCoupon) {
    if (checkingCode !== null) return;
    setCheckingCode(coupon.code);
    setNotice(null);
    setFeedback(null);
    try {
      const response = await fetch(`/api/promotions/coupons?locale=${locale}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setFeedback({ code: coupon.code, kind: "failure" });
        return;
      }
      const decoded = decodeCoupons(await response.json());
      if (decoded === null) {
        setFeedback({ code: coupon.code, kind: "failure" });
        return;
      }
      const active = filterActiveCoupons(decoded);
      setCoupons(active);
      if (!active.some(item => item.code === coupon.code)) {
        const message = ar
          ? "لم يعد هذا العرض متاحًا وتمت إزالته."
          : "This offer is no longer available and was removed.";
        setNotice(message);
        setFeedback({ code: coupon.code, kind: "withdrawn" });
        return;
      }
      await navigator.clipboard.writeText(coupon.code);
      setFeedback({ code: coupon.code, kind: "success" });
    } catch {
      setFeedback({ code: coupon.code, kind: "failure" });
    } finally {
      setCheckingCode(null);
    }
  }

  return (
    <>
      {notice && (
        <p className={page.notice} role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">{ar ? "جارٍ تحميل العروض…" : "Loading offers…"}</p>
      ) : error ? (
        <div className={page.panel} role="alert">
          <p>{ar ? "تعذّر تحميل العروض الآن." : "Unable to load offers right now."}</p>
          <button className={page.action} type="button" onClick={() => {
            setLoading(true);
            void loadCoupons();
          }}>
            {ar ? "حاول مجددًا" : "Retry"}
          </button>
        </div>
      ) : coupons.length === 0 ? (
        <div className={page.panel} role="status">
          <strong>{ar ? "لا توجد عروض متاحة حاليًا" : "No offers available right now"}</strong>
          <p>
            {ar
              ? "تحقق لاحقًا للاطلاع على الكوبونات والعروض الجديدة."
              : "Check back later for new coupons and promotions."}
          </p>
        </div>
      ) : (
        <ul className={styles.grid}>
          {coupons.map(coupon => {
            const rowFeedback = feedback?.code === coupon.code ? feedback.kind : undefined;
            return (
              <li className={page.panel} key={coupon.code} data-coupon-code={coupon.code}>
                <h2>{coupon.title}</h2>
                <p><strong>{coupon.benefit}</strong></p>
                <p>{ar ? "المتاجر/الأصناف المؤهلة: " : "Eligible: "}{coupon.targets}</p>
                <p>
                  {ar ? "الحد الأدنى للطلب: " : "Minimum spend: "}
                  <bdi dir="ltr">{coupon.minimum_spend} {coupon.currency}</bdi>
                </p>
                <p>{ar ? "الاستخدام: " : "Usage: "}{coupon.usage}</p>
                {coupon.terms && <p>{coupon.terms}</p>}
                <p>
                  {ar ? "ينتهي " : "Expires "}
                  <time dateTime={coupon.expires_at}>{formatCouponExpiry(coupon.expires_at, locale)}</time>
                </p>
                <div className={styles.stub}>
                  <bdi dir="ltr">{coupon.code}</bdi>
                  <button
                    className={page.action}
                    type="button"
                    disabled={checkingCode !== null}
                    aria-label={`${ar ? "نسخ" : "Copy"} ${coupon.code}`}
                    onClick={() => void copyOffer(coupon)}
                  >
                    {ar ? "نسخ" : "Copy"}
                  </button>
                </div>
                <p className={styles.feedback} role="status">
                  {rowFeedback === "success" ? (
                    <>{ar ? "تم نسخ " : "Copied "}<bdi dir="ltr">{coupon.code}</bdi></>
                  ) : rowFeedback === "failure" ? (
                    ar ? "تعذّر النسخ. يمكنك تحديد الكود ونسخه يدويًا." : "Couldn’t copy automatically. Select the code to copy it manually."
                  ) : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

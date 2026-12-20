"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import {
  bannerHref,
  decodeBanner,
  decodeBanners,
  type PromotionBanner,
  type PromotionLocale,
} from "@/lib/banners";
import styles from "./home-banners.module.css";

type Props = {
  locale?: PromotionLocale;
  root?: string;
};

export function HomeBanners({ locale = "ar", root = "" }: Props) {
  const router = useRouter();
  const [banners, setBanners] = useState<PromotionBanner[]>([]);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fetchSeq = useRef(0);
  const en = locale === "en";

  useEffect(() => {
    const seq = ++fetchSeq.current;
    const controller = new AbortController();

    fetch(`/api/promotions/banners?locale=${locale}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return decodeBanners(await response.json());
      })
      .then((decoded) => {
        if (controller.signal.aborted || seq !== fetchSeq.current) return;
        setBanners(decoded ?? []);
        setNotice(null);
      })
      .catch(() => {
        if (controller.signal.aborted || seq !== fetchSeq.current) return;
        setBanners([]);
      });

    return () => controller.abort();
  }, [locale]);

  async function openBanner(banner: PromotionBanner) {
    if (openingId !== null) return;
    setOpeningId(banner.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/promotions/banners/${banner.id}?locale=${locale}`, {
        cache: "no-store",
      });
      if (response.status === 404) {
        setBanners(current => current.filter(item => item.id !== banner.id));
        setNotice(en ? "This offer is no longer available." : "لم يعد هذا العرض متاحًا.");
        return;
      }
      if (!response.ok) {
        setNotice(en ? "Unable to open this offer right now." : "تعذّر فتح هذا العرض الآن.");
        return;
      }
      const verified = decodeBanner(await response.json());
      if (!verified) {
        setBanners(current => current.filter(item => item.id !== banner.id));
        setNotice(en ? "This offer is no longer available." : "لم يعد هذا العرض متاحًا.");
        return;
      }
      router.push(bannerHref(verified, root));
    } catch {
      setNotice(en ? "Unable to open this offer right now." : "تعذّر فتح هذا العرض الآن.");
    } finally {
      setOpeningId(null);
    }
  }

  if (!banners.length && !notice) return null;

  return (
    <section className={styles.section} aria-label={en ? "Featured promotions" : "العروض المميزة"}>
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      {banners.length > 0 && (
        <ul className={styles.rail}>
          {banners.map(banner => (
            <li key={banner.id} className={styles.card} data-banner-id={banner.id}>
              <button
                type="button"
                className={styles.trigger}
                disabled={openingId !== null}
                onClick={() => void openBanner(banner)}
              >
                <CatalogImage src={banner.image_url} alt="" className={styles.image} />
                <span className={styles.caption}>{banner.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

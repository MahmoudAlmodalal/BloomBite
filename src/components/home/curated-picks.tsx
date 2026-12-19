"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CatalogImage } from "@/components/catalog/catalog-menu";
import { useDestination } from "@/components/delivery/destination";
import { decodeDiscovery, type DiscoveryItem } from "@/lib/discovery";
import { DiscoveryHeading } from "./home-discovery";
import { DiscoveryGlyph } from "./home-discovery-glyph";
import styles from "./curated-picks.module.css";

type Props = {
  root?: string;
  locale?: "ar" | "en";
};

function availabilityLabel(
  locale: "ar" | "en",
  availability: { open: boolean; paused: boolean; in_stock?: boolean },
): { text: string; active: boolean } {
  const en = locale === "en";
  if (availability.paused) {
    return { text: en ? "Paused" : "متوقف مؤقتًا", active: false };
  }
  if (!availability.open) {
    return { text: en ? "Closed" : "مغلق", active: false };
  }
  if (availability.in_stock === false) {
    return { text: en ? "Sold out" : "نفد", active: false };
  }
  return { text: en ? "Available" : "متاح", active: true };
}

export function CuratedPicks({ root = "", locale = "ar" }: Props) {
  const { selection, loading } = useDestination();
  if (loading) return null;
  const latitude = selection?.latitude ?? "";
  const longitude = selection?.longitude ?? "";
  return <Picks key={`${latitude},${longitude}`} root={root} locale={locale} latitude={latitude} longitude={longitude} />;
}

function Picks({ root, locale, latitude, longitude }: Required<Props> & { latitude: string; longitude: string }) {
  const [items, setItems] = useState<DiscoveryItem[] | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (latitude && longitude) {
      params.set("latitude", latitude);
      params.set("longitude", longitude);
    }
    const query = params.size ? `?${params.toString()}` : "";

    fetch(`/api/discovery/featured${query}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return decodeDiscovery(await response.json());
      })
      .then((decoded) => {
        if (controller.signal.aborted || requestId !== requestRef.current) return;
        setItems(decoded ?? []);
      })
      .catch(() => {
        if (controller.signal.aborted || requestId !== requestRef.current) return;
        setItems([]);
      });

    return () => controller.abort();
  }, [latitude, longitude]);

  if (!items || items.length === 0) {
    return null;
  }

  const en = locale === "en";

  return (
    <section
      className={styles.section}
      aria-label={en ? "Curated picks" : "اختيارات بلوم بايت"}
      data-curated-picks="true"
    >
      <DiscoveryHeading
        title={en ? "Curated picks" : "اختيارات بلوم بايت"}
        caption={en ? "Selected by BloomBite editors" : "اختيارات محررة من فريق بلوم بايت"}
        icon={<DiscoveryGlyph name="store" />}
      />
      <ul className={styles.grid}>
        {items.map((item) => {
          const badge = availabilityLabel(locale, item.availability);
          if (item.type === "restaurant") {
            return (
              <li
                key={`restaurant:${item.id}`}
                data-placement-type="restaurant"
                data-placement-id={item.id}
              >
                <article className={styles.card}>
                  <CatalogImage src={item.image_url} alt="" className={styles.photo} />
                  <div className={styles.copy}>
                    <span className={styles.kind}>{en ? "Restaurant" : "مطعم"}</span>
                    <h3>
                      <Link
                        className={styles.open}
                        href={`${root}/restaurants/${item.slug}`}
                        prefetch={false}
                      >
                        {item.name[locale]}
                      </Link>
                    </h3>
                    <p>{item.description[locale]}</p>
                    <div className={styles.meta}>
                      <span className={`${styles.status} ${badge.active ? styles.statusOpen : ""}`}>
                        {badge.text}
                      </span>
                    </div>
                  </div>
                </article>
              </li>
            );
          }

          return (
            <li
              key={`product:${item.id}`}
              data-placement-type="product"
              data-placement-id={item.id}
            >
              <article className={styles.card}>
                <CatalogImage src={item.image_url} alt="" className={styles.photo} />
                <div className={styles.copy}>
                  <span className={styles.kind}>{en ? "Dish" : "طبق"}</span>
                  <h3>
                    <Link
                      className={styles.open}
                      href={`${root}/restaurants/${item.restaurant.slug}?dish=${encodeURIComponent(item.id)}`}
                      prefetch={false}
                    >
                      {item.name[locale]}
                    </Link>
                  </h3>
                  <p>{item.restaurant.name[locale]}</p>
                  <div className={styles.meta}>
                    <bdi className={styles.price} dir="ltr">
                      {item.price.amount} {item.price.currency}
                    </bdi>
                    <span className={`${styles.status} ${badge.active ? styles.statusOpen : ""}`}>
                      {badge.text}
                    </span>
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

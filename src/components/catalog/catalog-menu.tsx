"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Coverage } from "@/components/delivery/coverage";
import { RestaurantReviews } from "@/components/reviews/restaurant-reviews";
import type { Menu, MenuAvailability } from "@/lib/catalog";
import styles from "./catalog-menu.module.css";

type ImageProps = { src: string | null; alt: string; className?: string };

export function CatalogImage({ src, alt, className }: ImageProps) {
  const [failed, setFailed] = useState<string>();
  if (!src || src === failed) {
    return (
      <span className={`${styles.placeholder} ${className ?? ""}`} data-placeholder aria-hidden="true">
        <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <path d="M2 11h20a10 10 0 0 1-20 0ZM7 21h10M7 7c2-2-2-3 0-5m5 5c2-2-2-3 0-5m5 5c2-2-2-3 0-5" />
        </svg>
      </span>
    );
  }

  // Serve dish uploads from the configured catalog even on a local HTTP installation.
  const upload = /^https:\/\/[^/]+\/api\/v1\/photos\/([a-f0-9-]{36})$/i.exec(src);
  const image = upload ? "/catalog-photos/" + upload[1] : src;
  return (
    <Image unoptimized width={640} height={480} src={image} alt={alt} className={className}
      referrerPolicy="no-referrer" onError={() => setFailed(src)} />
  );
}

type MenuProps = {
  menu: Menu;
  availability: MenuAvailability | null;
  lang: "ar" | "en";
  homeHref: string;
  alternateRoot: string;
  dark: boolean;
};

type StatusProps = { en: boolean; open?: boolean; paused?: boolean; in_stock?: boolean };

export function Availability({ en, open, paused, in_stock }: StatusProps) {
  return <>
    {paused && <strong className={styles.notice}>{en ? "Ordering paused" : "الطلبات متوقفة مؤقتًا"}</strong>}
    {open === false && <strong className={styles.notice}>{en ? "Restaurant closed" : "المطعم مغلق"}</strong>}
    {in_stock === false && <strong className={styles.notice}>{en ? "Sold out" : "نفد المخزون"}</strong>}
  </>;
}

export function CatalogMenu({ menu, lang, homeHref, alternateRoot, dark, availability }: MenuProps) {
  const en = lang === "en";
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("section");
  const ratingParam = searchParams.get("rating");
  const selected = menu.sections.find(section => section.id === selectedId);
  const sections = selected ? [selected] : menu.sections;
  const query = new URLSearchParams();
  if (selected) query.set("section", selected.id);
  if (ratingParam && /^[1-5]$/.test(ratingParam)) query.set("rating", ratingParam);
  const suffix = query.toString();
  const otherHref = `${alternateRoot}/restaurants/${menu.slug}${suffix ? `?${suffix}` : ""}`;

  // Keep the filter in direct links and across language changes without a server navigation.
  function filter(id?: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("section", id);
    else url.searchParams.delete("section");
    window.history.replaceState(null, "", url);
  }

  return (
    <main className={styles.menu} lang={lang} dir={en ? "ltr" : "rtl"}
      data-restaurant-id={menu.id} data-theme={dark ? "dark" : "light"}>
      <nav className={styles.nav}>
        <Link href={homeHref} prefetch={false}>
          <span aria-hidden="true">{en ? "←" : "→"}</span> {en ? "Restaurants" : "المطاعم"}
        </Link>
        <Link href={(homeHref === "/" ? "" : homeHref) + "/cart"}>{en ? "Cart" : "السلة"}</Link>
        <Link href={otherHref} lang={en ? "ar" : "en"} prefetch={false}>{en ? "العربية" : "English"}</Link>
      </nav>
      <header className={styles.header}>
        <CatalogImage className={styles.cover} src={menu.cover_url} alt="" />
        <div>
          <h1>{menu.name[lang]}</h1>
          <p>{menu.description[lang]}</p>
          {availability ? <Availability en={en} open={availability.open} paused={availability.paused} /> :
            <>
              <p>{en ? "Availability unknown" : "حالة التوفر غير معروفة"}</p>
              <button type="button" className={styles.retry} disabled={pending}
                onClick={() => startTransition(() => router.refresh())}>
                {en ? "Check availability again" : "تحقق من التوفر مجددًا"}
              </button>
            </>}
        </div>
      </header>
      <Coverage restaurantId={menu.id} en={en} root={homeHref === "/" ? "" : homeHref} />
      <RestaurantReviews slug={menu.slug} lang={lang} />
      {menu.sections.length === 0 ? (
        <p role="status">{en ? "No menu sections yet" : "لا توجد أقسام في القائمة بعد"}</p>
      ) : (
        <div className={styles.filters} role="group" aria-label={en ? "Menu sections" : "أقسام القائمة"}>
          <button type="button" aria-pressed={!selected} onClick={() => filter()}>{en ? "All" : "الكل"}</button>
          {menu.sections.map(section => (
            <button type="button" key={section.id} data-section-id={section.id}
              aria-pressed={selected === section} onClick={() => filter(section.id)}>
              {section.name[lang]}
            </button>
          ))}
        </div>
      )}
      {sections.map(section => (
        <section key={section.id}>
          <h2>{section.name[lang]}</h2>
          {section.items.length === 0 && (
            <p role="status">{en ? "No dishes in this section" : "لا توجد أطباق في هذا القسم"}</p>
          )}
          <div className={styles.dishes}>
            {section.items.map(dish => (
              <article key={dish.id} data-dish-id={dish.id}>
                <CatalogImage className={styles.photo} src={dish.image_url} alt="" />
                <div>
                  <h3>
                    <Link prefetch={false} href={`?dish=${dish.id}${selected ? `&section=${selected.id}` : ""}`}>
                      {dish.name[lang]}
                    </Link>
                  </h3>
                  <p>{dish.description[lang]}</p>
                  {availability?.sold_out.includes(dish.id) && <Availability en={en} in_stock={false} />}
                  <span className="sr-only">{en ? "Price" : "السعر"} </span>
                  <bdi dir="ltr">{dish.price.amount} {dish.price.currency}</bdi>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

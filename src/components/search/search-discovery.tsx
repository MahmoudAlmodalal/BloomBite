"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { SearchGlyph } from "./search-glyph";
import styles from "./search-discovery.module.css";

const recentSearches = [
  { title: "كنافة", width: 91 }, { title: "شاورما", width: 101 },
  { title: "رامن", width: 87 }, { title: "بيتزا مارغريتا", width: 123 },
];
const trending = [
  ["١", 25, "برجر", "+٢٣٪ هالأسبوع"], ["٢", 28, "شاورما دجاج", "الأكثر طلبًا بالليل"],
  ["٣", 31, "رامن", "جديد بحيّك"], ["٤", 28, "كنافة نابلسية", "بوقت الحلو"],
  ["٥", 28, "سلطة سيزر", "خيار خفيف"],
] as const;
const categories = [
  { title: "برجر", src: "/bloombite/search/burger.png", inset: true },
  { title: "شاورما", src: "/bloombite/home/kitchen-souad.jpg" },
  { title: "بيتزا", src: "/bloombite/search/pizza.png", inset: true },
  { title: "آسيوي", src: "/bloombite/home/restaurant-ramen.png" },
  { title: "حلويات", src: "/bloombite/search/dessert.png" },
];
const recentlyViewed = [
  { title: "رامن هاوس", time: "4.8 • ٢٥ د", src: "/bloombite/home/restaurant-ramen.png" },
  { title: "بيتزا نابولي", time: "4.6 • ٣٠ د", src: "/bloombite/search/napoli.jpg" },
];

const enRecent = [
  { title: "Margherita Pizza", width: 155 }, { title: "Kunafa", width: 102 },
  { title: "Shawarma", width: 121 }, { title: "Ramen", width: 102 },
];
const enTrending = [
  ["1", 26, "Burger", "+23% this week"], ["2", 27, "Chicken Shawarma", "Most ordered at night"],
  ["3", 27, "Ramen", "New nearby"], ["4", 28, "Nablusi Kunafa", "Dessert time"],
  ["5", 27, "Caesar Salad", "Light option"],
] as const;
const enCategoryLabels = ["Burger", "Shawarma", "Pizza", "Asian", "Desserts"] as const;
const enViewed = [
  { ...recentlyViewed[0], title: "Ramen House", time: "4.8 • 25 min" },
  { ...recentlyViewed[1], title: "Napoli Pizza", time: "4.6 • 30 min" },
];

function ResultItem({ href, className, children }: { href?: string; className: string; children: ReactNode }) {
  return href ? <Link className={className} href={href}>{children}</Link> : <span className={className}>{children}</span>;
}

export function SearchDiscovery({ locale = "ar", englishResultsHref, englishRestaurantHref, arabicResultsHref, arabicRestaurantHref, theme = "light" }: {
  locale?: "ar" | "en";
  theme?: "light" | "dark";
  englishResultsHref?: string;
  englishRestaurantHref?: string;
  arabicResultsHref?: string;
  arabicRestaurantHref?: string;
}) {
  const en = locale === "en";
  const root = en ? (theme === "dark" ? "/en/dark" : "/en") : (theme === "dark" ? "/ar/dark" : "");
  const prompt = en ? "What are you craving?" : "شو نفسك تاكل؟";
  const resultsHref = en ? englishResultsHref : (theme === "dark" ? arabicResultsHref : "/search/results?from=search");
  const restaurantHref = en ? englishRestaurantHref : arabicRestaurantHref;
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(en ? enRecent : recentSearches);
  const input = useRef<HTMLInputElement>(null);
  function selectQuery(value: string) {
    setQuery(value);
    input.current?.focus();
  }
  return (
    <div className={styles.screen} dir={en ? "ltr" : "rtl"} lang={locale} data-theme={theme}>
      <header className={styles.header}>
        <div className={styles.titleBar}>
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
          <div className={styles.titleRow}>
            <Link href={root || "/"} className={styles.back} aria-label={en ? "Back" : "رجوع"}><SearchGlyph name="back" /></Link>
            <h1>{en ? "Search" : "بحث"}</h1>
          </div>
        </div>
        <div className={styles.searchBar}>
          <form className={styles.field} role="search" data-empty={!query} onSubmit={(event) => { event.preventDefault(); if (query.trim()) router.push(`${root}/search/no-results`); }}>
            <SearchGlyph name="magnifier" />
            <input ref={input} type="search" aria-label={prompt} placeholder={prompt} value={query} onChange={(e) => setQuery(e.target.value)} />
            <SearchGlyph name="mic" />
          </form>
        </div>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.content}>
          {recent.length > 0 && <section aria-labelledby="search-recent">
            <div className={styles.sectionTitle}><h2 id="search-recent">{en ? "Recent searches" : "عمليات البحث الأخيرة"}</h2><button type="button" onClick={() => setRecent([])}>{en ? "Clear all" : "مسح الكل"}</button></div>
            <ul className={styles.recent}>
              {recent.map(({ title, width }) => (
                <li key={title} style={{ width }}>
                  <button type="button" className={styles.recentSelect} onClick={() => selectQuery(title)}><SearchGlyph name="recent" />{title}</button>
                  <button type="button" aria-label={`${en ? "Remove" : "حذف"} ${title}`} onClick={() => setRecent((items) => items.filter((item) => item.title !== title))}><SearchGlyph name="remove" /></button>
                </li>
              ))}
            </ul>
          </section>}
          <section aria-labelledby="search-trends">
            <div className={styles.sectionTitle}><h2 id="search-trends">{en ? "Trending nearby" : "الأكثر بحثًا بحيّك"}</h2></div>
            <ul>
              {(en ? enTrending : trending).map(([rank, width, title, caption], index) => (
                <li key={rank}>
                  <ResultItem className={styles.trend} href={resultsHref}>
                    <span className={styles.rank} data-highlight={index < 3} style={{ width }}>{rank}</span>
                    <span className={styles.trendLabel}><strong>{title}</strong><span>{caption}</span></span>
                    <SearchGlyph name="trend" />
                  </ResultItem>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="search-categories">
            <div className={styles.sectionTitle}><h2 id="search-categories">{en ? "Browse by category" : "تصفّح حسب الصنف"}</h2></div>
            <ul className={styles.categories}>
              {categories.map(({ title, src, inset }, index) => (
                <li key={title}>
                  <ResultItem className={styles.category} href={resultsHref}>
                    <span className={styles.categoryPhoto} data-inset={Boolean(inset)}><Image alt="" src={src} fill sizes="60px" /></span>
                    {en ? enCategoryLabels[index] : title}
                  </ResultItem>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="search-viewed">
            <div className={styles.sectionTitle}><h2 id="search-viewed">{en ? "Recently viewed" : "شفتها مؤخرًا"}</h2></div>
            <ul className={styles.viewed}>
              {(en ? enViewed : recentlyViewed).map(({ title, time, src }) => {
                const content = <>
                  <span className={styles.viewedPhoto}><Image alt="" src={src} fill sizes="48px" /></span>
                  <span className={styles.viewedCopy}><strong>{title}</strong><span><SearchGlyph name="rating" /><bdi>{time}</bdi></span></span>
                </>;
                return (
                <li key={title}>
                  {restaurantHref ? <Link className={styles.viewedCard} href={restaurantHref}>{content}</Link> :
                    <div className={styles.viewedCard}>{content}</div>}
                </li>);
              })}
            </ul>
          </section>
        </div>
      </main>
      <span className={styles.indicator} aria-hidden="true" />
    </div>
  );
}

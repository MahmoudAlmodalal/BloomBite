"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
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

export function SearchDiscovery() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(recentSearches);
  const input = useRef<HTMLInputElement>(null);
  function selectQuery(value: string) {
    setQuery(value);
    input.current?.focus();
  }
  return (
    <div className={styles.screen} dir="rtl" lang="ar" data-theme="light">
      <header className={styles.header}>
        <div className={styles.titleBar}>
          <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
          <div className={styles.titleRow}>
            <Link href="/" className={styles.back} aria-label="رجوع"><SearchGlyph name="back" /></Link>
            <h1>بحث</h1>
          </div>
        </div>
        <div className={styles.searchBar}>
          <form className={styles.field} role="search" data-empty={!query} onSubmit={(event) => { event.preventDefault(); if (query.trim()) router.push("/search/no-results"); }}>
            <SearchGlyph name="magnifier" />
            <input ref={input} type="search" aria-label="شو نفسك تاكل؟" placeholder="شو نفسك تاكل؟" value={query} onChange={(e) => setQuery(e.target.value)} />
            <SearchGlyph name="mic" />
          </form>
        </div>
      </header>
      <main className={styles.scroll} tabIndex={0}>
        <div className={styles.content}>
          {recent.length > 0 && <section aria-labelledby="search-recent">
            <div className={styles.sectionTitle}><h2 id="search-recent">عمليات البحث الأخيرة</h2><button type="button" onClick={() => setRecent([])}>مسح الكل</button></div>
            <ul className={styles.recent}>
              {recent.map(({ title, width }) => (
                <li key={title} style={{ width }}>
                  <button type="button" className={styles.recentSelect} onClick={() => selectQuery(title)}><SearchGlyph name="recent" />{title}</button>
                  <button type="button" aria-label={`حذف ${title}`} onClick={() => setRecent((items) => items.filter((item) => item.title !== title))}><SearchGlyph name="remove" /></button>
                </li>
              ))}
            </ul>
          </section>}
          <section aria-labelledby="search-trends">
            <div className={styles.sectionTitle}><h2 id="search-trends">الأكثر بحثًا بحيّك</h2></div>
            <ul>
              {trending.map(([rank, width, title, caption], index) => (
                <li key={rank}>
                  <Link className={styles.trend} href="/search/results?from=search">
                    <span className={styles.rank} data-highlight={index < 3} style={{ width }}>{rank}</span>
                    <span className={styles.trendLabel}><strong>{title}</strong><span>{caption}</span></span>
                    <SearchGlyph name="trend" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="search-categories">
            <div className={styles.sectionTitle}><h2 id="search-categories">تصفّح حسب الصنف</h2></div>
            <ul className={styles.categories}>
              {categories.map(({ title, src, inset }) => (
                <li key={title}>
                  <Link className={styles.category} href="/search/results?from=search">
                    <span className={styles.categoryPhoto} data-inset={Boolean(inset)}><Image alt="" src={src} fill sizes="60px" /></span>
                    {title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="search-viewed">
            <div className={styles.sectionTitle}><h2 id="search-viewed">شفتها مؤخرًا</h2></div>
            <ul className={styles.viewed}>
              {recentlyViewed.map(({ title, time, src }) => (
                <li key={title} className={styles.viewedCard}>
                  <span className={styles.viewedPhoto}><Image alt="" src={src} fill sizes="48px" /></span>
                  <span className={styles.viewedCopy}><strong>{title}</strong><span><SearchGlyph name="rating" /><bdi>{time}</bdi></span></span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <span className={styles.indicator} aria-hidden="true" />
    </div>
  );
}

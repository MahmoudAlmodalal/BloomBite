"use client";

import { useId, useRef, useState } from "react";
import { api } from "@/components/identity/api";
import type { Point } from "./destination";
import { validPoint } from "./pin-grid";
import styles from "./location-assistance.module.css";

type Props = {
  en: boolean;
  onPoint: (point: Point & { address?: string }) => void;
};

type Place = Point & { label: string };

function PlaceSearch({ en, onPoint }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | "loading" | "failed" | null>(null);
  const generation = useRef(0);

  async function search() {
    if (!query.trim() || results === "loading") return;
    const request = ++generation.current;
    setResults("loading");
    try {
      const response = await api<{ results: Place[] }>("delivery/search", { query: query.trim() });
      if (!Array.isArray(response.results) || !response.results.every(place =>
        typeof place.label === "string" && place.label.trim() && validPoint(place)
      )) throw new Error();
      if (request === generation.current) setResults(response.results);
    } catch {
      if (request === generation.current) setResults("failed");
    }
  }

  return <>
    <div className={styles.search}>
      <label>{en ? "Find a place" : "ابحث عن مكان"}
        <input type="search" dir="auto" maxLength={250} value={query}
          onChange={event => {
            generation.current++;
            setResults(null);
            setQuery(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void search();
            }
          }} />
      </label>
      <button type="button" disabled={!query.trim() || results === "loading"} onClick={search}>
        {results === "failed" ? (en ? "Retry search" : "أعد البحث") :
          results === "loading" ? (en ? "Searching…" : "جارٍ البحث…") : (en ? "Search" : "بحث")}
      </button>
    </div>
    {results === "failed" && <p role="alert">{en ? "Search unavailable. Try again or place the pin manually." :
      "البحث غير متاح. أعد المحاولة أو حدد الموقع يدوياً."}</p>}
    {Array.isArray(results) && <div className={styles.matches} aria-live="polite">
      <p>{results.length ? (en ? "Choose a match" : "اختر موقعاً") :
        (en ? "No matches. Try a nearby landmark." : "لا توجد نتائج. جرب البحث عن معلم قريب.")}</p>
      {results.map(({ label, latitude, longitude }, index) =>
        <button type="button" key={index} dir="auto" onClick={() => {
          setResults(null);
          setQuery("");
          onPoint({ address: label, latitude, longitude });
        }}>{label}</button>)}
    </div>}
  </>;
}

export function LocationAssistance({ en, onPoint }: Props) {
  const explanation = useId();
  const [status, setStatus] = useState<"locating" | "denied" | "unavailable" | null>(null);
  const [position, setPosition] = useState<Point | null>(null);

  function locate() {
    setPosition(null);
    setStatus("locating");
    try {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        setPosition({ latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) });
        setStatus(null);
      }, error => setStatus(error.code === 1 ? "denied" : "unavailable"), { timeout: 10000 });
    } catch {
      setStatus("unavailable");
    }
  }

  return <section>
    <PlaceSearch en={en} onPoint={onPoint} />
    <p id={explanation}>{en
      ? "Location access is optional. We use your position to suggest a delivery pin. You can also set it manually."
      : "السماح بالوصول إلى موقعك اختياري. نستخدمه لاقتراح نقطة التوصيل، ويمكنك تحديدها يدويًا."}</p>
    <button type="button" onClick={locate} aria-describedby={explanation} disabled={status === "locating"}>
      {status === "locating" ? (en ? "Locating…" : "جارٍ تحديد الموقع…") : (en ? "Use my location" : "استخدم موقعي")}
    </button>
    {status === "denied" && <p role="alert">{en ? "Location access denied. Place the pin manually." : "تم رفض إذن الموقع. حدد الموقع يدوياً."}</p>}
    {status === "unavailable" && <p role="alert">{en ? "Location unavailable. Try again or place the pin manually." : "الموقع غير متاح. حاول مجدداً أو حدد الموقع يدوياً."}</p>}
    {position && <button type="button" onClick={() => {
      onPoint(position);
      setPosition(null);
    }}>
      {en ? "Place pin here" : "ضع الدبوس هنا"} · <bdi dir="ltr">{position.latitude}, {position.longitude}</bdi>
    </button>}
  </section>;
}

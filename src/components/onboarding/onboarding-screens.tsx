"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HomeNav } from "@/components/home/home-nav";
import { HomeGlyph } from "@/components/home/home-glyph";
import { IntroSlide } from "./intro-slide";
import { Glyph } from "./onboarding-glyph";
import styles from "./onboarding.module.css";

export function SplashScreen({ theme = "light" }: { theme?: "light" | "dark" }) {
  const root = theme === "dark" ? "/en/dark" : "/en";
  const router = useRouter();
  useEffect(() => {
    const timer = window.setTimeout(() => router.replace(`${root}/onboarding/restaurants`), 2600);
    return () => window.clearTimeout(timer);
  }, [router, root]);
  return (
    <main className={styles.splash} lang="en" dir="ltr" data-theme={theme}>
      <span className={styles.time}>9:41</span>
      <div className={styles.logo}><Image src="/bloombite/onboarding/splash-logo.png" alt="BloomBite" fill priority sizes="324px" /></div>
      {theme === "dark" && <svg className={styles.steam} viewBox="0 0 46 34" width="46" height="34" fill="none" aria-hidden="true"><path d="M7 33C1 28 13 24 7 18C1 12 13 8 7 1" /><path d="M23 33C17 28 29 24 23 18C17 12 29 8 23 1" /><path d="M39 33C33 28 45 24 39 18C33 12 45 8 39 1" /></svg>}
      <p>Your favorite food… in one tap</p>
      <div className={styles.loader} aria-label="Loading"><span /><span /><span /></div>
      <span className={styles.indicator} aria-hidden="true" />
    </main>
  );
}

export function OnboardingSlide({ slide, theme = "light" }: { slide: "restaurants" | "customize" | "delivery"; theme?: "light" | "dark" }) {
  return <IntroSlide slide={slide} locale="en" theme={theme} />;
}

type LocationTheme = "light" | "dark";

function DarkStatusBar() {
  return <div className={styles.darkStatusBar} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>;
}

export function LocationPermissionScreen({ theme = "light" }: { theme?: LocationTheme }) {
  const dark = theme === "dark";
  return (
    <main className={styles.statusScreen} lang="en" dir="ltr" data-theme={theme} data-location-preview>
      <span className={styles.blob} aria-hidden="true" />
      <div className={styles.illustration} aria-hidden="true"><span /><span><Glyph name="pin" /></span><i /><i /><i /><i /></div>
      <h1>Delivery location preview</h1>
      <p>This demo doesn’t ask for your location or check delivery availability.</p>
      <Link className={styles.ghost} href={dark ? "/en/dark/account/addresses?from=location" : "/en/account/addresses?from=location"}>View sample addresses</Link>
      <footer><Link className={styles.primary} href={dark ? "/en/dark/sign-in" : "/en/sign-in"}>Continue demo</Link></footer>
    </main>
  );
}

export function OutOfCoverageScreen({ theme = "light" }: { theme?: LocationTheme }) {
  const dark = theme === "dark";
  return (
    <main className={styles.statusScreen} lang="en" dir="ltr" data-theme={theme} data-location-preview>
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.statusHeader}><strong>Location</strong><Link href={dark ? "/en/dark/location" : "/en/location"} aria-label="Back">{dark ? <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M15.83 10H4.17m5.83 5.83L4.17 10 10 4.17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : "‹"}</Link></header>
      <div className={styles.illustration} aria-hidden="true"><span /><span><Glyph name="map" /></span><i /><i /><i /><i /></div>
      <h1>Coverage example</h1>
      <p>This example shows what a coverage screen can look like. Your location wasn’t checked.</p>
      <footer><Link className={styles.primary} href={dark ? "/en/dark/account/addresses?from=coverage" : "/en/account/addresses?from=coverage"}>View sample addresses</Link></footer>
    </main>
  );
}

export function HomeLoadingScreen({ theme = "light" }: { theme?: "light" | "dark" }) {
  const dark = theme === "dark";
  const router = useRouter();
  useEffect(() => {
    const timer = window.setTimeout(() => router.replace(dark ? "/en/dark" : "/en"), 1600);
    return () => window.clearTimeout(timer);
  }, [router, dark]);
  const blocks = [48,14,12,54,54,250,20,14,92,92,92,92,92,20,150,150];
  return (
    <main className={styles.loading} lang="en" dir="ltr" data-theme={theme} aria-label="Home loading">
      {dark ? <DarkStatusBar /> : <span className={styles.statusTime}>9:41</span>}
      {blocks.map((height, index) => <span className={styles.skeleton} data-index={index} style={{ height }} key={index} />)}
      {dark ? <div className={styles.loadingNav}><HomeNav locale="en" homeHref="/en/dark" cartHref="/en/dark/cart" cartCount={2} /></div> : <footer><strong>Home</strong><span>Cart</span><span>Orders</span><span>Account</span></footer>}
    </main>
  );
}

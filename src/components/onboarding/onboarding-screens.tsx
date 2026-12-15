"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HomeNav } from "@/components/home/home-nav";
import { HomeGlyph } from "@/components/home/home-glyph";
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

const slides = {
  restaurants: {
    image: "/bloombite/onboarding/restaurants.jpg",
    step: 1,
    title: "All your restaurants in one place",
    text: "Discover a wide range of restaurants and signature dishes, and enjoy new flavors that suit your taste and satisfy every craving.",
    action: "Next",
    href: "/en/onboarding/customize",
  },
  customize: {
    image: "/bloombite/onboarding/customize.jpg",
    step: 2,
    title: "Your meal, your way",
    text: "Pick your favorite meal, customize its ingredients and add-ons, and order in a few simple steps to enjoy every bite.",
    action: "Next",
    href: "/en/onboarding/delivery",
  },
  delivery: {
    image: "/bloombite/onboarding/delivery.jpg",
    step: 3,
    title: "Delicious food, delivered with ease",
    text: "Enjoy your favorite meal effortlessly and follow your order live, from preparation until it reaches your door.",
    action: "Let's start",
    href: "/en/location",
  },
} as const;

export function OnboardingSlide({ slide, theme = "light" }: { slide: keyof typeof slides; theme?: "light" | "dark" }) {
  const root = theme === "dark" ? "/en/dark" : "/en";
  const source = slides[slide];
  return (
    <main className={styles.slide} lang="en" dir="ltr" data-theme={theme} data-step={source.step}>
      <div className={styles.photo}><Image src={source.image} alt="" fill priority sizes="390px" /></div>
      <span className={styles.slideTime}>9:41</span>
      <div className={styles.pagination} data-step={source.step} aria-label={`Onboarding step ${source.step} of 3`}><span /><span /><span /></div>
      <Link className={styles.skip} href={`${root}/location`}>Skip</Link>
      <section className={styles.panel} data-step={source.step}>
        <h1>{source.title}</h1>
        <p>{source.text}</p>
      </section>
      <Link className={styles.primary} href={`${root}${source.href.slice(3)}`}>{source.action}</Link>
      <span className={styles.indicator} aria-hidden="true" />
    </main>
  );
}

type LocationTheme = "light" | "dark";

function DarkStatusBar() {
  return <div className={styles.darkStatusBar} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>;
}

export function LocationPermissionScreen({ theme = "light" }: { theme?: LocationTheme }) {
  const dark = theme === "dark";
  return (
    <main className={styles.statusScreen} lang="en" dir="ltr" data-theme={theme}>
      <span className={styles.blob} aria-hidden="true" />
      {dark ? <DarkStatusBar /> : <span className={styles.statusTime}>9:41</span>}
      <div className={styles.illustration} aria-hidden="true"><span /><span><Glyph name="pin" /></span><i /><i /><i /><i /></div>
      <h1>Where should we deliver?</h1>
      <p>Allow location access so we can show nearby restaurants and accurate delivery times.</p>
      {dark ? <button className={styles.ghost} type="button" disabled>Enter address manually</button> : <Link className={styles.ghost} href="/en/account/addresses">Enter address manually</Link>}
      <footer>{dark ? <Link className={styles.primary} href="/en/dark/sign-in">Use my current location<HomeGlyph name="pin" /></Link> : <Link className={styles.primary} href="/en/sign-in">Use my current location<Glyph name="pin" /></Link>}</footer>
    </main>
  );
}

export function OutOfCoverageScreen({ theme = "light" }: { theme?: LocationTheme }) {
  const dark = theme === "dark";
  return (
    <main className={styles.statusScreen} lang="en" dir="ltr" data-theme={theme}>
      <span className={styles.blob} aria-hidden="true" />
      <header className={styles.statusHeader}>{dark ? <DarkStatusBar /> : <span>9:41</span>}<h1>Location</h1><Link href={dark ? "/en/dark/location" : "/en/location"} aria-label="Back">{dark ? <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M15.83 10H4.17m5.83 5.83L4.17 10 10 4.17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg> : "‹"}</Link></header>
      <div className={styles.illustration} aria-hidden="true"><span /><span><Glyph name="map" /></span><i /><i /><i /><i /></div>
      <h1>We&apos;re not in your area yet</h1>
      <p>We&apos;re expanding our coverage soon. Try another address or let us notify you when we arrive.</p>
      <button className={styles.ghost} type="button" disabled>Notify me when available</button>
      <footer>{dark ? <button className={styles.primary} type="button" disabled>Change location</button> : <Link className={styles.primary} href="/en/account/addresses">Change location</Link>}</footer>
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

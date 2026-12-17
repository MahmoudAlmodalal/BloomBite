"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { IntroSlide } from "./intro-slide";
import { StatusScreen } from "../status/status-screen";
import status from "../status/status.module.css";
import { DarkArOnboardingGlyph as Glyph } from "./dark-ar-onboarding-glyph";
import styles from "./dark-ar-onboarding.module.css";

const root = "/ar/dark";
const dir = "/bloombite/onboarding";
export function DarkArSplash() {
  const router = useRouter();
  useEffect(()=>{const timer=window.setTimeout(()=>router.replace(`${root}/onboarding/restaurants`),2600);return ()=>window.clearTimeout(timer);},[router]);
  return <main className={`${styles.screen} ${styles.splash}`} lang="ar" dir="rtl" data-theme="dark">
    <span className={styles.clock} aria-hidden="true" dir="ltr">9:41</span>
    <div className={styles.logo}><Image src={`${dir}/splash-logo.png`} alt="BloomBite" fill sizes="324px" priority/></div>
    <div className={styles.steam} aria-hidden="true">{Array.from({length:3},(_,i)=><Glyph key={i} name="steam"/>)}</div>
    <p>أكلك المفضل… بضغطة</p><div className={styles.dots} role="status" aria-label="جارٍ التحميل"><span/><span/><span/></div><span className={styles.indicator} aria-hidden="true"/>
  </main>;
}
export function DarkArIntro({ slide }: { slide: "restaurants" | "customize" | "delivery" }) {
  return <IntroSlide slide={slide} locale="ar" theme="dark" />;
}

export function DarkArLocation({ outside = false, signInHref }: { outside?: boolean; signInHref?: string }) {
  const addresses = `${root}/account/addresses?from=${outside ? "coverage" : "location"}`;
  const actionHref = outside ? addresses : signInHref;
  return <StatusScreen locale="ar" theme="dark" variant="dark-ar-location" title={outside ? "الموقع" : undefined} backHref={outside ? `${root}/location` : undefined} backIcon={<Glyph name="back"/>} visual={<Glyph name={outside?"map":"pin"}/>}
    heading={outside ? "مثال على تغطية التوصيل" : "معاينة موقع التوصيل"}
    description={outside ? "هذا مثال على شاشة التغطية. لم يتم التحقق من موقعك." : "هذا عرض تجريبي. لا نطلب إذن الموقع أو نتحقق من توفر التوصيل."}
    footer={actionHref && <Link className={status.bottomAction} href={actionHref}>{outside ? "عرض عناوين تجريبية" : "متابعة العرض التجريبي"}</Link>}>
    {!outside && <Link className={status.changeMethod} href={addresses}>عرض عناوين تجريبية</Link>}
  </StatusScreen>;
}

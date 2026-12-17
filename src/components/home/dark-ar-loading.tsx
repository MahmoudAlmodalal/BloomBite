"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { HomeGlyph } from "./home-glyph";
import { HomeNav } from "./home-nav";
import styles from "./dark-ar-loading.module.css";

// Figma 338:1595 to 338:1610: x, y, width, height, corner radius.
const blocks = [[20,60,48,48,16],[222,62,148,14,7],[262,86,108,12,6],[20,124,62,54,18],[94,124,276,54,27],[17,196,356,250,26],[270,468,100,20,10],[20,470,90,14,7],[17,505,64,92,20],[90,505,64,92,20],[163,505,64,92,20],[236,505,64,92,20],[309,505,64,92,20],[250,620,120,20,10],[17,656,172,150,22],[201,656,172,150,22]] as const;
export function DarkArLoading() {
  const router=useRouter();
  useEffect(()=>{const timer=window.setTimeout(()=>router.replace("/ar/dark"),1600);return ()=>window.clearTimeout(timer);},[router]);
  return <main className={styles.screen} lang="ar" dir="rtl" data-theme="dark" aria-label="جارٍ تحميل الصفحة الرئيسية">
    <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal"/></div>
    {blocks.map(([left,top,width,height,borderRadius],index)=><span className={styles.block} data-index={index} aria-hidden="true" key={`${left}-${top}`} style={{left,top,width,height,borderRadius}}/>)}
    <div className={styles.nav}><HomeNav cartCount={2}/></div>
  </main>;
}

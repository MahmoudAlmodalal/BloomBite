"use client";

import { useState } from "react";
import type { AccountLocale } from "./demo-account-page";
import page from "./demo-account-page.module.css";
import styles from "./demo-coupons.module.css";

export function CopyDemoCode({ code, locale }: { code: string; locale: AccountLocale }) {
  const [result, setResult] = useState<"success" | "failure">();
  const ar = locale === "ar";
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setResult("success");
    } catch {
      setResult("failure");
    }
  }
  return <>
    <div className={styles.stub}><bdi dir="ltr">{code}</bdi><button className={page.action} type="button" aria-label={`${ar ? "نسخ" : "Copy"} ${code}`} onClick={copy}>{ar ? "نسخ" : "Copy"}</button></div>
    <p className={styles.feedback} role="status">{result === "success" ? <>{ar ? "تم نسخ " : "Copied "}<bdi>{code}</bdi></> : result === "failure" ? (ar ? "تعذّر النسخ. يمكنك تحديد الكود ونسخه يدويًا." : "Couldn’t copy automatically. Select the code to copy it manually.") : ""}</p>
  </>;
}

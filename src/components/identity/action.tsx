"use client";

import { useState } from "react";
import { replaceSession, RequestError } from "./api";

const messages: Record<string, [string, string]> = {
  expired: ["Code expired. Request a new one.", "انتهت صلاحية الرمز. اطلب رمزًا جديدًا."],
  throttled: ["Too many attempts. Wait and try again.", "محاولات كثيرة. انتظر ثم حاول مجددًا."],
  invalid_name: ["Enter a valid name.", "أدخل اسمًا صالحًا."],
  too_large: ["Choose a photo up to 5 MB.", "اختر صورة حتى ٥ ميغابايت."],
  invalid_password: ["Check your current password.", "تحقق من كلمة المرور الحالية."],
  weak_password: ["Choose a stronger password.", "اختر كلمة مرور أقوى."],
  invalid_photo: ["Choose a valid JPEG, PNG or WebP up to 5 MB.", "اختر صورة JPEG أو PNG أو WebP حتى ٥ ميغابايت."],
  invalid_phone: ["Use 7 to 15 digits for your phone number.", "استخدم من ٧ إلى ١٥ رقمًا للهاتف."],
  already_enrolled: ["Already enrolled. Enter your authenticator code.", "سبق التسجيل. أدخل رمز تطبيق المصادقة."],
};

export function useAction(en: boolean, authenticated = false) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const message = error || notice;

  function reset() {
    setNotice("");
    setError("");
  }

  async function run(action: () => Promise<void>, fallback?: string) {
    if (busy) return;
    reset();
    setBusy(true);
    try {
      await action();
    } catch (reason) {
      if (reason instanceof RequestError) {
        if (authenticated && (reason.status === 401 || reason.message === "forbidden")) {
          replaceSession("/sign-in");
          return;
        }
        const code = reason.status === 429 ? "throttled" : reason.message;
        setError((code === "invalid_password" && !authenticated ? undefined : messages[code]?.[en ? 0 : 1]) ?? fallback ??
          (en ? "Check your details and try again." : "تحقق من البيانات وحاول مجددًا."));
      } else {
        setError(en ? "Connection failed. Try again." : "تعذر الاتصال. حاول مجددًا.");
      }
    } finally {
      setBusy(false);
    }
  }
  return {
    busy, run, reset, setNotice,
    feedback: message && <p role={error ? "alert" : "status"}>{message}</p>,
  };
}

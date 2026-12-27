"use client";

import { useState } from "react";
import { replaceSession, RequestError } from "./api";

const messages: Record<string, [string, string]> = {
  invalid_email: ["Enter a valid email address.", "أدخل بريدًا إلكترونيًا صالحًا."],
  incomplete_profile: ["Complete both translations and contact details before submitting.", "أكمل البيانات باللغتين ومعلومات التواصل قبل الإرسال."],
  invalid_profile: ["Check your restaurant details.", "تحقق من بيانات المطعم."],
  invalid_transition: ["This action is no longer available. Refresh the page.", "لم يعد هذا الإجراء متاحًا. حدّث الصفحة."],
  stale_revision: ["The listing changed. Copy your edits and refresh the page.", "تغيّرت بيانات المطعم. انسخ تعديلاتك وحدّث الصفحة."],
  retry: ["Another change was made. Review the latest version before retrying.", "حدث تغيير آخر. راجع النسخة الحالية قبل إعادة المحاولة."],
  last_owner: ["Another owner must accept an invitation first.", "يجب أن يقبل مالك آخر الدعوة أولًا."],
  already_member: ["This person is already a team member.", "هذا الشخص عضو في الفريق بالفعل."],
  delivery_failed: ["The invitation could not be delivered. Try again.", "تعذّر إيصال الدعوة. حاول مجددًا."],
  expired: ["Code expired. Request a new one.", "انتهت صلاحية الرمز. اطلب رمزًا جديدًا."],
  throttled: ["Too many attempts. Wait and try again.", "محاولات كثيرة. انتظر ثم حاول مجددًا."],
  invalid_name: ["Enter a valid name.", "أدخل اسمًا صالحًا."],
  too_large: ["Choose a photo up to 5 MB.", "اختر صورة حتى ٥ ميغابايت."],
  invalid_password: ["Check your current password.", "تحقق من كلمة المرور الحالية."],
  weak_password: ["Choose a stronger password.", "اختر كلمة مرور أقوى."],
  invalid_photo: ["Choose a valid JPEG, PNG or WebP up to 5 MB.", "اختر صورة JPEG أو PNG أو WebP حتى ٥ ميغابايت."],
  invalid_phone: ["Use 7 to 15 digits for your phone number.", "استخدم من ٧ إلى ١٥ رقمًا للهاتف."],
  already_enrolled: ["Already enrolled. Enter your authenticator code.", "سبق التسجيل. أدخل رمز تطبيق المصادقة."],
  closure_unconfirmed: ["Closure was not confirmed. Check your account before trying again.", "لم يُؤكَّد إغلاق الحساب. تحقق من حسابك قبل المحاولة مجددًا."],
};

export function useAction(en: boolean, authenticated = false) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const message = error || notice;

  function reset() {
    setConflict(false);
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
        setConflict(authenticated && (code === "retry" || code === "stale_revision"));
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
    feedback: message && <p role={error ? "alert" : "status"}>{message}
      {conflict && <> <a href={window.location.pathname} target="_blank" rel="noopener">
        {en ? "Open current version in a new tab" : "افتح النسخة الحالية في علامة تبويب جديدة"}
      </a></>}
    </p>,
  };
}

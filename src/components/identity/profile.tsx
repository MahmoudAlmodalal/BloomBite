"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { api, appRoot, profilePhoto, replaceSession, RequestError, type Session } from "./api";
import { useAction } from "./action";

function Photo({ user }: { user: Session }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const en = user.language === "en";
  useEffect(() => {
    let current = true;
    let url: string | undefined;
    profilePhoto(user.id).then(blob => {
      if (!current) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(error => {
      if (!current) return;
      if (error instanceof RequestError && [401, 403].includes(error.status)) replaceSession("/sign-in");
      else setFailed(true);
    });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [user.id]);
  if (failed) return <p role="alert">{en ? "Could not load your photo." : "تعذر تحميل صورتك."}</p>;
  return src && <Image unoptimized src={src} width={80} height={80} alt={en ? "Profile photo" : "صورة الحساب"} />;
}

export function Profile({ user }: { user: Session }) {
  const en = user.language === "en";
  const { run, busy, feedback, setNotice, reset } = useAction(en, true);
  const [email, setEmail] = useState("");
  const [closing, setClosing] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closePassword = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (closing) closePassword.current?.focus();
    else if (restoreFocus.current) closeButton.current?.focus();
    restoreFocus.current = closing;
  }, [closing]);
  const [profile, setProfile] = useState(user);
  const [version, setVersion] = useState(0);
  return <fieldset disabled={busy}>
    {profile.has_photo && <Photo key={"photo-" + version} user={profile} />}
    <form method="post" key={version} onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      if (!(values.get("photo") as File).name) values.delete("photo");
      void run(async () => {
        setProfile(await api<Session>("account/profile", values, user.id));
        setVersion(v => v + 1);
        setNotice(en ? "Profile saved." : "تم حفظ الملف الشخصي.");
      });
    }}>
      <label>{en ? "Name" : "الاسم"}<input name="name" required maxLength={150} defaultValue={profile.name} /></label>
      <label>{en ? "Phone" : "الهاتف"}<input name="phone" dir="ltr" type="tel" defaultValue={profile.phone} /></label>
      <label>{en ? "Photo" : "الصورة"}<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" /></label>
      <p>{en ? "JPEG, PNG or WebP up to 5 MB and 12 MP." : "JPEG أو PNG أو WebP حتى ٥ ميغابايت و١٢ ميغابكسل."}</p>
      <button type="submit">{en ? "Save profile" : "حفظ الملف الشخصي"}</button>
    </form>
    {feedback}
    <details>
      <summary>{en ? "Language and theme" : "اللغة والمظهر"}</summary>
      <form method="post" onSubmit={event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        void run(async () => {
          const saved = await api<Session>("account/profile", values, user.id);
          window.location.replace(appRoot(saved.language, saved.theme) + "/account");
        }, en ? "Preferences not saved. Try again." : "لم تُحفظ التفضيلات. حاول مجددًا.");
      }}>
        <label>{en ? "Language" : "اللغة"}
          <select name="language" defaultValue={user.language}><option value="ar">العربية</option><option value="en">English</option></select>
        </label>
        <label>{en ? "Theme" : "المظهر"}
          <select name="theme" defaultValue={user.theme}>
            <option value="light">{en ? "Light" : "فاتح"}</option><option value="dark">{en ? "Dark" : "داكن"}</option>
          </select>
        </label>
        <button type="submit">{en ? "Save preferences" : "حفظ التفضيلات"}</button>
      </form>
    </details>
    <details>
      <summary>{en ? "Change email" : "تغيير البريد الإلكتروني"}</summary>
      <form key={email} method="post" onSubmit={event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        void run(async () => {
          if (email) {
            await api("account/email/verify", { email, code: values.code }, user.id);
            replaceSession(appRoot(user.language, user.theme) + "/account");
          } else {
            await api("account/email", values, user.id);
            setEmail(String(values.email));
          }
        });
      }}>
        {email ? <>
          <p>{en ? "Enter the code sent to" : "أدخل الرمز المرسل إلى"} <bdi>{email}</bdi></p>
          <label>{en ? "Email code" : "رمز البريد الإلكتروني"}<input name="code" autoComplete="one-time-code" required /></label>
          <button type="button" onClick={() => setEmail("")}>{en ? "Start over" : "البدء مجددًا"}</button>
        </> : <>
          <label>{en ? "New email" : "البريد الجديد"}<input name="email" type="email" dir="ltr" required /></label>
          <label>{en ? "Current password" : "كلمة المرور الحالية"}<input type="password" name="password" autoComplete="current-password" required /></label>
        </>}
        <button type="submit">{email ? (en ? "Verify email" : "تأكيد البريد") : (en ? "Send code" : "إرسال الرمز")}</button>
      </form>
    </details>
    <details>
      <summary>{en ? "Privacy and data retention" : "الخصوصية والاحتفاظ بالبيانات"}</summary>
      <p>{en ? "We store your account details, profile photo, preferences, delivery address and instructions, order history, and access and audit records. There is no automatic deletion schedule." : "نحتفظ ببيانات حسابك وصورة الملف الشخصي والتفضيلات وعنوان التوصيل وتعليماته وسجل الطلبات وسجلات الوصول والتدقيق. لا يوجد جدول حذف تلقائي حاليًا."}</p>
    </details>
    {closing ? <form method="post" onSubmit={event => {
      event.preventDefault();
      const password = new FormData(event.currentTarget).get("password");
      void run(async () => {
        const result = await api<{ ok?: boolean }>("account/close", { password }, user.id);
        if (result?.ok !== true) {
          throw new RequestError(200, "closure_unconfirmed");
        }
        try {
          sessionStorage.setItem("bloombite-closure-confirmed", String(Date.now()));
        } catch { /* Sign out even when storage is unavailable. */ }
        replaceSession(appRoot(user.language, user.theme) + "/sign-in");
      }, en ? "Closure was not confirmed. Check your account before trying again." : "لم يُؤكَّد إغلاق الحساب. تحقق من حسابك قبل المحاولة مجددًا.");
    }}>
      <p id="closure-effects">{en ? "You'll lose access to all workspaces on every device. Closing your account doesn't cancel or refund outstanding orders. Ask support about them before closing. Your email stays reserved. We keep your account details, photo, preferences, access history and audit records." :
        "ستفقد الوصول إلى جميع مساحات العمل على كل الأجهزة. لن تُلغى الطلبات المعلقة أو تُرد مبالغها تلقائيًا. تواصل مع الدعم بشأنها قبل الإغلاق. سيبقى بريدك محجوزًا، وسنحتفظ ببيانات حسابك وصورتك وتفضيلاتك وسجل الوصول والتدقيق."} <a href={appRoot(user.language, user.theme) + "/orders"}>{en ? "Review your orders" : "مراجعة طلباتك"}</a></p>
      <label>{en ? "Confirm password" : "تأكيد كلمة المرور"}<input ref={closePassword} aria-describedby="closure-effects" type="password" name="password" required autoComplete="current-password" /></label>
      <button type="submit">{en ? "Confirm closure" : "تأكيد الإغلاق"}</button>
      <button type="button" onClick={() => { reset(); setClosing(false); }}>{en ? "Cancel" : "إلغاء"}</button>
    </form> : <button ref={closeButton} type="button" onClick={() => { reset(); setClosing(true); }}>{en ? "Request account closure" : "طلب إغلاق الحساب"}</button>}
  </fieldset>;
}

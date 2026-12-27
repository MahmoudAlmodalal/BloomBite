"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, appRoot, replaceSession, type Session } from "./api";
import { useAction } from "./action";
import { isDashboardRoute } from "@/components/dashboard/paths";
import styles from "./identity.module.css";

const titles = {
  "sign-in": ["Sign in", "تسجيل الدخول"],
  register: ["Create account", "إنشاء حساب"],
  otp: ["Verify email", "تأكيد البريد الإلكتروني"],
  "forgot-password": ["Reset password", "استعادة كلمة المرور"],
  "new-password": ["Set new password", "تعيين كلمة مرور جديدة"],
  invite: ["Join with invitation", "الانضمام بدعوة"],
};
export type Scene = keyof typeof titles;

export function Auth({ initial, en, destination }: { initial: Scene; en: boolean; destination: string }) {
  const [scene, setScene] = useState(initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { run, busy, feedback, reset, setNotice } = useAction(en);
  const title = titles[scene][en ? 0 : 1];
  const verify = scene === "otp";
  const challenge = verify || scene === "new-password";
  const login = scene === "sign-in";
  useEffect(() => {
    if (!login) return;
    // A failed session check or a sign-in URL alone cannot confirm closure.
    try {
      const confirmed = Number(sessionStorage.getItem("bloombite-closure-confirmed"));
      sessionStorage.removeItem("bloombite-closure-confirmed");
      if (confirmed > Date.now() - 60_000 && confirmed <= Date.now()) {
        setNotice(en ? "Account closure confirmed. You have been signed out on all devices." :
          "تم تأكيد إغلاق حسابك وتسجيل خروجك من جميع الأجهزة.");
      }
    } catch { /* Storage may be disabled. */ }
  }, [en, login, setNotice]);
  const invitation = scene === "invite";
  const sent = en ? "If eligible, you’ll receive a code by email." : "ستصلك رسالة بالرمز إذا كنت مؤهلاً.";
  function change(next: Scene) {
    reset();
    setPassword("");
    setScene(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = form.get("code");
    void run(async () => {
      if (login) {
        const user = await api<Session>("auth/login", { email, password });
        const target = (isDashboardRoute(destination) ? "" : appRoot(user.language, user.theme)) + destination;
        replaceSession(
          target,
          destination.startsWith("/checkout") || destination === "/cart",
          true,
        );
      } else if (scene === "register" || scene === "forgot-password") {
        if (scene === "register") {
          await api("auth/register", { email, password });
          setScene("otp");
        } else {
          await api("auth/recover", { email });
          change("new-password");
        }
        setNotice(sent);
      } else {
        if (invitation) await api("auth/invite/register", { email, password, token: form.get("token") });
        else await api(verify ? "auth/verify" : "auth/reset", { email, password, code });
        change("sign-in");
        setNotice(en ? "You can now sign in." : "يمكنك الآن تسجيل الدخول.");
      }
    }, login ? (en ? "Check your email and password." : "تحقق من البريد وكلمة المرور.") :
       invitation ? (en ? "Check the recipient, invitation and password." : "تحقق من الدعوة والبريد الإلكتروني وكلمة المرور.") :
       challenge ? (en ? "Check your code and password or request a new code." : "تحقق من الرمز وكلمة المرور أو اطلب رمزًا جديدًا.") :
       scene === "register" ? (en ? "Check your email and choose a stronger password." : "تحقق من بريدك واختر كلمة مرور أقوى.") : undefined);
  }

  return <>
    <h1>{title}</h1>
    {feedback}
    <form onSubmit={submit} key={scene} method="post">
      <fieldset disabled={busy}>
        {invitation && <p>{en ? "Already registered? Accept the invitation in Account. If your last assignment ended, use your existing password here." : "لديك حساب؟ اقبل الدعوة من حسابك. إذا انتهت آخر عضوية لك، استخدم كلمة مرورك الحالية هنا."}</p>}
        <label>{en ? "Email" : "البريد الإلكتروني"}
          <input dir="ltr" name="email" type="email" autoComplete="email" value={email} required onChange={e => setEmail(e.target.value)} />
        </label>
        {challenge && <label>{en ? "Email code" : "رمز البريد الإلكتروني"}
          <input dir="ltr" name="code" inputMode="numeric" autoComplete="one-time-code" required />
        </label>}
        {invitation && <label>{en ? "Invitation code" : "رمز الدعوة"}
          <input dir="ltr" type="password" name="token" autoComplete="off" required />
        </label>}
        {scene !== "forgot-password" && <label>{scene === "new-password" ? (en ? "New password" : "كلمة المرور الجديدة") : (en ? "Password" : "كلمة المرور")}
          <input dir="ltr" type="password" autoComplete={login ? "current-password" : "new-password"} minLength={login ? undefined : 8} value={password} required onChange={e => setPassword(e.target.value)} />
        </label>}
        <button type="submit">{title}</button>
        {challenge && <button type="button" onClick={() => run(async () => {
          await api(verify ? "auth/resend" : "auth/recover", { email });
          setNotice(sent);
        })}>{en ? "Resend code" : "إعادة إرسال الرمز"}</button>}
      </fieldset>
    </form>
    <nav>
      {(login ? ["register", "forgot-password", "invite"] as const : ["sign-in"] as const).map(next =>
        <button type="button" key={next} disabled={busy} className={styles.link} onClick={() => change(next)}>{titles[next][en ? 0 : 1]}</button>)}
      {scene === "register" && <button type="button" className={styles.link} disabled={busy} onClick={() => change("otp")}>{en ? "I have a code" : "لدي رمز"}</button>}
    </nav>
  </>;
}

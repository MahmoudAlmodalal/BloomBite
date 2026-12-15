"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { Glyph } from "./auth-glyph";
import styles from "./auth.module.css";

type AuthTheme = { theme?: "light" | "dark" };

type Field = { readOnly?: boolean; label: string; icon: "mail" | "lock" | "person"; placeholder: string; type?: string; eye?: boolean };

function AuthShell({ top, back = false, children, demo, theme }: { top: number; back?: boolean; children: ReactNode; demo: string } & AuthTheme) {
  const router = useRouter();
  return (
    <main className={styles.screen} lang="en" dir="ltr" data-theme={theme} data-panel={top} aria-describedby="auth-demo-note">
      <p className="sr-only" id="auth-demo-note">{demo}</p>
      <div className={styles.brand}><Image src="/bloombite/auth/brand.jpg" alt="" fill priority sizes="390px" /></div>
      <div className={styles.status} aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      {back && <button className={styles.back} type="button" onClick={() => router.back()} aria-label="Back"><Glyph name="back" /></button>}
      <section className={styles.sheet} data-top={top} style={{ top }}>{children}</section>
      <span className={styles.indicator} aria-hidden="true" />
    </main>
  );
}

function Field({ label, icon, placeholder, type = "text", eye = false, readOnly = false }: Field) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <span className={styles.control}><Glyph name={icon} /><input type={type} placeholder={placeholder} autoComplete="off" readOnly={readOnly} />{eye && <Glyph name="eye" />}</span>
    </label>
  );
}

function Social({ text }: { text: string }) {
  return (
    <>
      <div className={styles.divider}><span /><p>{text}</p><span /></div>
      <div className={styles.social}>
        <button type="button" disabled aria-label="Continue with Google"><Glyph name="google" /></button>
        <button type="button" disabled aria-label="Continue with Apple"><Glyph name="apple" /></button>
        <button type="button" disabled aria-label="Continue with Facebook"><Glyph name="facebook" /></button>
      </div>
    </>
  );
}

export function SignInScreen({ theme = "light" }: AuthTheme) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  return (
    <AuthShell theme={theme} top={223} demo="This is a local design demo. It does not authenticate or send credentials.">
      <h1>Welcome back!</h1>
      <p className={styles.subtitle}>Sign in to continue to your account.</p>
      <div className={styles.fields} data-screen="sign-in">
        <Field readOnly={dark} label="Email" icon="mail" placeholder="name@example.com" type="email" />
        <Field readOnly={dark} label="Password" icon="lock" placeholder="********************" type="password" eye />
      </div>
      <Link className={styles.forgot} href={`${root}/forgot-password`}>Forgot password?</Link>
      {dark ? <button className={styles.cta} disabled type="button">Sign in</button> : <Link className={styles.cta} href="/en/loading">Sign in</Link>}
      <Social text="Or sign in with" />
      <p className={styles.switch}>New to BloomBite? <Link href={`${root}/register`}>Create an account</Link></p>
    </AuthShell>
  );
}

export function RegisterScreen({ theme = "light" }: AuthTheme) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  return (
    <AuthShell theme={theme} top={192} back demo="This is a local design demo. It does not create an account or send credentials.">
      <h1>New account, tastier food!</h1>
      <p className={styles.subtitle}>Create your account in a minute and order your favorite food.</p>
      <div className={styles.fields} data-screen="register">
        <Field readOnly={dark} label="Full name" icon="person" placeholder="e.g. Zeinab Ahmad" />
        <Field readOnly={dark} label="Email" icon="mail" placeholder="name@example.com" type="email" />
        <Field readOnly={dark} label="Password" icon="lock" placeholder="********************" type="password" eye />
      </div>
      <label className={styles.terms}><input type="checkbox" checked readOnly /><span>I agree to the <b>Terms & Conditions</b> and <b>Privacy Policy</b></span></label>
      {dark ? <button className={styles.cta} disabled type="button">Create account</button> : <Link className={styles.cta} href="/en/loading">Create account</Link>}
      <Social text="Or sign up with" />
      <p className={styles.switch}>Have an account? <Link href={`${root}/sign-in`}>Sign in</Link></p>
    </AuthShell>
  );
}

export function ForgotPasswordScreen({ theme = "light" }: AuthTheme) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  const [method, setMethod] = useState<"email" | "phone">("email");
  return (
    <AuthShell theme={theme} top={349} back demo="This is a local design demo. It does not send a verification code.">
      <h1>Forgot password?</h1>
      <p className={styles.subtitle}>No worries! Choose a recovery method and we&apos;ll send you a verification code.</p>
      <div className={styles.toggle} role="radiogroup" aria-label="Recovery method">
        <button type="button" data-active={method === "email"} onClick={() => setMethod("email")}><Glyph name="mail" />Email</button>
        <button type="button" data-active={method === "phone"} onClick={() => setMethod("phone")}><Glyph name="person" />Phone number</button>
      </div>
      <div className={styles.fields} data-screen="forgot"><Field readOnly={dark} label="Email" icon="mail" placeholder="name@example.com" type="email" /></div>
      <p className={styles.info}>{dark && <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="7.5" stroke="currentColor" strokeWidth="1.5" /><path d="M9 8.5V12m0-6v.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>}You&apos;ll receive a 4-digit code, valid for 10 minutes.</p>
      <Link className={styles.cta} href={`${root}/otp`}>Send verification code</Link>
      <p className={styles.switch}>Remembered it? <Link href={`${root}/sign-in`}>Back to sign in</Link></p>
    </AuthShell>
  );
}

export function OtpScreen({ theme = "light" }: AuthTheme) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  return (
    <AuthShell theme={theme} top={371} back demo="This is a local design demo. It does not verify a code.">
      <h1>Enter verification code</h1>
      <p className={styles.subtitle}>We sent a 4-digit code to name@example.com</p>
      <Link className={styles.edit} href={`${root}/forgot-password`}>Edit email</Link>
      <div className={styles.otp} aria-label="Verification code demo">
        <output>3</output><output>7</output><output><i /></output><output />
      </div>
      <p className={styles.timer}>{dark && <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.667" stroke="currentColor" strokeWidth="2" /><path d="M8 4v4l2.667 1.333" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>}Resend in <bdi>00:45</bdi></p>
      <Link className={styles.cta} href={`${root}/new-password`}>Verify</Link>
    </AuthShell>
  );
}

export function NewPasswordScreen({ theme = "light" }: AuthTheme) {
  const dark = theme === "dark";
  const root = dark ? "/en/dark" : "/en";
  return (
    <AuthShell theme={theme} top={323} back demo="This is a local design demo. It does not save a password.">
      <h1>New password</h1>
      <p className={styles.subtitle}>Choose a strong password you haven&apos;t used before.</p>
      <div className={styles.fields} data-screen="new-password">
        <Field readOnly={dark} label="New password" icon="lock" placeholder="••••••••••" type="password" eye />
        <Field readOnly={dark} label="Confirm password" icon="lock" placeholder="••••••••••" type="password" eye />
      </div>
      <Link className={styles.cta} href={`${root}/sign-in`}>Save password</Link>
    </AuthShell>
  );
}

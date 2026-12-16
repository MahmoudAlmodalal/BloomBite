import Image from "next/image";
import Link from "next/link";
import { DemoAccountPage, type AccountLocale, type AccountTheme } from "../account/demo-account-page";
import page from "../account/demo-account-page.module.css";
import styles from "./demo-auth.module.css";

export type AuthScene = "sign-in" | "register" | "forgot-password" | "otp" | "new-password";
const details = {
  en: {
    "sign-in": { title: "Sign-in preview", description: "You can browse the demo without an account. This screen doesn’t accept an email or password." },
    register: { title: "Account creation preview", description: "No account is created. This screen doesn’t collect a name, email or password." },
    "forgot-password": { title: "Password reset preview", description: "No recovery email or text will be sent. You can see the next screen using a sample code." },
    otp: { title: "Verification code preview", description: "This is an example code. Nothing was sent, and the code can’t verify an account." },
    "new-password": { title: "New-password preview", description: "This is the last screen of the reset preview. No password was entered, saved or changed." },
  },
  ar: {
    "sign-in": { title: "معاينة تسجيل الدخول", description: "يمكنك تصفّح العرض التجريبي بدون حساب. هذه الشاشة لا تستقبل بريدًا إلكترونيًا أو كلمة مرور." },
    register: { title: "معاينة إنشاء حساب", description: "لن يتم إنشاء حساب. هذه الشاشة لا تجمع الاسم أو البريد الإلكتروني أو كلمة المرور." },
    "forgot-password": { title: "معاينة استعادة كلمة المرور", description: "لن يتم إرسال رسالة استعادة عبر البريد أو الهاتف. يمكنك فتح الشاشة التالية باستخدام مثال على الرمز." },
    otp: { title: "معاينة رمز التحقق", description: "هذا رمز للعرض فقط. لم يتم إرسال أي شيء، ولا يمكن استخدام الرمز للتحقق من حساب." },
    "new-password": { title: "معاينة كلمة المرور الجديدة", description: "هذه آخر شاشة في معاينة الاستعادة. لم يتم إدخال كلمة مرور أو حفظها أو تغييرها." },
  },
} as const;
const previous = { "sign-in": "location", register: "sign-in", "forgot-password": "sign-in", otp: "forgot-password", "new-password": "otp" } as const;

export function DemoAuth({ locale, theme, scene }: { locale: AccountLocale; theme: AccountTheme; scene: AuthScene }) {
  const ar = locale === "ar";
  const root = theme === "dark" ? `/${locale}/dark` : "/en";
  const { title, description } = details[locale][scene];
  const reset = scene === "forgot-password" || scene === "otp" || scene === "new-password";
  const mainAction = scene === "forgot-password" ? ["otp", ar ? "عرض رمز تجريبي" : "View sample code"] :
    scene === "otp" ? ["new-password", ar ? "معاينة الخطوة التالية" : "Preview next step"] :
    scene === "new-password" ? ["sign-in", ar ? "العودة لمعاينة تسجيل الدخول" : "Return to sign-in preview"] :
    ["", ar ? "تصفّح العرض بدون حساب" : "Browse demo without an account"];
  const steps = ar ? ["الاستعادة", "رمز تجريبي", "الشاشة الأخيرة"] : ["Recovery", "Sample code", "Last screen"];
  const step = scene === "forgot-password" ? 0 : scene === "otp" ? 1 : 2;
  return <DemoAccountPage locale={locale} theme={theme} title={title} back={`${root}/${previous[scene]}`} view="demo-auth">
    <div className={page.notice}><strong>{ar ? "عرض تجريبي" : "Demo preview"}</strong>{description}</div>
    <div className={`${page.columns} ${styles.layout}`}>
      <section className={`${page.panel} ${styles.content}`}>
        <h2>{reset ? (ar ? "خطوات معاينة الاستعادة" : "Reset preview steps") : (ar ? "جرّب قائمة بلوم بايت" : "Explore BloomBite")}</h2>
        {reset && <ol className={styles.steps} aria-label={ar ? "خطوات الاستعادة التجريبية" : "Demo reset steps"}>
          {steps.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined}>{label}</li>)}
        </ol>}
        {scene === "otp" && <p className={styles.code}><span>{ar ? "مثال على الرمز:" : "Example code:"}</span><bdi dir="ltr">3712</bdi></p>}
        {!reset && <p>{ar ? "تصفّح الأصناف وجرّب السلة بدون تسجيل دخول." : "Browse the catalog and try the cart without signing in."}</p>}
        <Link className={`${page.action} ${styles.primary}`} href={mainAction[0] ? `${root}/${mainAction[0]}` : root}>{mainAction[1]}</Link>
        {scene === "sign-in" && <div className={styles.secondary}>
          <Link href={`${root}/register`}>{ar ? "معاينة إنشاء حساب" : "Preview account creation"}</Link>
          <Link href={`${root}/forgot-password`}>{ar ? "معاينة استعادة كلمة المرور" : "Preview password reset"}</Link>
        </div>}
        {scene === "register" && <div className={styles.secondary}><Link href={`${root}/sign-in`}>{ar ? "معاينة تسجيل الدخول" : "Sign-in preview"}</Link></div>}
      </section>
      <div className={styles.hero} aria-hidden="true">
        <Image src={ar ? "/bloombite/onboarding/restaurants.jpg" : "/bloombite/auth/brand.jpg"} alt="" fill sizes="(min-width: 768px) 53vw, 430px" />
        <span lang="en" dir="ltr">BloomBite</span>
      </div>
    </div>
  </DemoAccountPage>;
}

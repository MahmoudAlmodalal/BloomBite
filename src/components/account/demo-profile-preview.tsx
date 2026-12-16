import { DemoAccountPage, demoAccountRoot, type AccountLocale } from "./demo-account-page";
import styles from "./demo-account-page.module.css";

export function DemoProfilePreview({ locale = "en" }: { locale?: AccountLocale } = {}) {
  const ar = locale === "ar";
  const root = demoAccountRoot(locale, "dark");
  const missing = ar ? "غير مضاف" : "Not provided";
  return <DemoAccountPage locale={locale} theme="dark" title={ar ? "معاينة الملف الشخصي" : "Profile preview"} back={root} view="demo-profile">
    <div className={styles.notice}><strong>{ar ? "معاينة تجريبية" : "Demo preview"}</strong>{ar ? "هاي بيانات خيالية للعرض فقط. ما في حساب فعلي لتعدّله أو تحفظ فيه بيانات." : "This is a fictional profile. There’s no real account to edit or save details to."}</div>
    <div className={styles.columns}>
      <section className={`${styles.panel} ${styles.profilePerson}`} aria-label={ar ? "هوية تجريبية" : "Sample identity"}>
        <span className={styles.profileInitial} aria-hidden="true">{ar ? "ز" : "G"}</span>
        <div><h2>{ar ? "زائر تجريبي" : "Demo Guest"}</h2><p>{ar ? "ملف للعرض فقط" : "Read-only example"}</p></div>
      </section>
      <section className={styles.panel} aria-labelledby="sample-profile-details">
        <h2 id="sample-profile-details">{ar ? "معلومات تجريبية" : "Example details"}</h2>
        <dl className={styles.profileDetails}>
          <div><dt>{ar ? "البريد الإلكتروني" : "Email"}</dt><dd><bdi dir="ltr">guest@example.com</bdi></dd></div>
          <div><dt>{ar ? "رقم الجوال" : "Phone number"}</dt><dd>{missing}</dd></div>
          <div><dt>{ar ? "تاريخ الميلاد" : "Date of birth"}</dt><dd>{missing}</dd></div>
        </dl>
      </section>
    </div>
  </DemoAccountPage>;
}

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { HomeGlyph } from "../home/home-glyph";
import { Glyph } from "./auth-glyph";
import { DarkArAuthGlyph as ArGlyph } from "./dark-ar-auth-glyph";
import styles from "./dark-ar-auth.module.css";

const root = "/ar/dark";
const image = "/bloombite/onboarding/restaurants.jpg";
type Scene = "sign-in" | "register" | "forgot-password" | "otp" | "new-password";
const copy = {
  "sign-in": {title:"يا هلا برجعتك!",subtitle:"سجّل دخولك للمتابعة إلى حسابك.",action:"تسجيل الدخول",back:undefined},
  register: {title:"حساب جديد، أكل أطيب!",subtitle:"أنشئ حسابك خلال دقيقة واطلب أكلك المفضل.",action:"إنشاء حساب",back:"/sign-in"},
  "forgot-password": {title:"نسيت كلمة المرور؟",subtitle:"ولا يهمك! اختار طريقة الاستعادة وبنبعتلك رمز تحقق.",action:"إرسال رمز التحقق",back:"/sign-in"},
  otp: {title:"أدخل رمز التحقق",subtitle:<>أرسلنا رمز من ٤ أرقام إلى بريدك <bdi>name@example.com</bdi></>,action:"تحقّق",back:"/forgot-password"},
  "new-password": {title:"كلمة مرور جديدة",subtitle:"اختار كلمة مرور قوية ما استخدمتها قبل.",action:"حفظ كلمة المرور",back:"/otp"},
} as const satisfies Record<Scene,{title:string;subtitle:ReactNode;action:string;back?:string}>;

function FixtureField({ index=1, label, placeholder, icon, eye=false }: { index?: number;label:string;placeholder:string;icon:"mail"|"lock"|"person";eye?:boolean }) {
  return <label className={styles.field} data-index={index}><span>{label}</span><span className={styles.input}><Glyph name={icon}/><input type="text" readOnly autoComplete="off" placeholder={placeholder}/>{eye && <Glyph name="eye"/>}</span></label>;
}
function Social({ register }: { register?: boolean }) {
  return <><div className={styles.divider}><span/>{register?"أو سجّل باستخدام":"أو سجل الدخول باستخدام"}<span/></div><div className={styles.social}>
    <button disabled aria-label="المتابعة عبر Google"><Glyph name="google"/></button><button disabled aria-label="المتابعة عبر Apple"><Glyph name="apple"/></button><button disabled aria-label="المتابعة عبر Facebook"><Glyph name="facebook"/></button>
  </div></>;
}
const email=<FixtureField label="البريد الإلكتروني" placeholder="name@example.com" icon="mail"/>;
export function DarkArAuth({ scene }: { scene:Scene }) {
  const {title,subtitle,action,back}=copy[scene];
  return <main className={styles.screen} data-theme="dark" data-scene={scene} lang="ar" dir="rtl" aria-describedby="ar-auth-note">
    <p id="ar-auth-note" className="sr-only">شاشة عرض تجريبية. لا تُرسل بيانات أو رموز تحقق ولا يتم تسجيل الدخول.</p>
    <div className={styles.hero}><Image src={image} alt="" fill sizes="390px" priority/></div><div className={styles.panel} aria-hidden="true"/><div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal"/></div>
    {back && <Link className={styles.back} href={`${root}${back}`} aria-label="رجوع"><ArGlyph name="back"/></Link>}
    <h1>{title}</h1><p className={styles.subtitle}>{subtitle}</p>
    {scene==="sign-in" && <>{email}<FixtureField index={2} label="كلمة المرور" icon="lock" placeholder="********************" eye/><button disabled className={styles.forgot}>نسيت كلمة المرور؟</button><Social/><p className={styles.switch}>جديد على <bdi>BloomBite</bdi>؟ &nbsp; أنشئ حسابًا</p></>}
    {scene==="register" && <><FixtureField label="الاسم الكامل" icon="person" placeholder="مثال: زينب أحمد"/><FixtureField index={2} label="البريد الإلكتروني" icon="mail" placeholder="name@example.com"/><FixtureField index={3} label="كلمة المرور" icon="lock" placeholder="********************" eye/><label className={styles.terms}><input type="checkbox" checked readOnly disabled/>أوافق على الشروط والأحكام وسياسة الخصوصية</label><Social register/><p className={styles.switch}>عندك حساب؟ سجّل الدخول</p></>}
    {scene==="forgot-password" && <><div className={styles.toggle}><button disabled aria-pressed="true"><ArGlyph name="methodMail"/>البريد الإلكتروني</button><button disabled aria-pressed="false"><ArGlyph name="phone"/>رقم الجوال</button></div>{email}<p className={styles.info}><ArGlyph name="info"/>رح يوصلك رمز من ٤ أرقام، صالح لمدة ١٠ دقائق.</p><p className={styles.switch}>تذكّرتها؟ رجوع لتسجيل الدخول</p></>}
    {scene==="otp" && <><Link className={styles.edit} href={`${root}/forgot-password`}>تعديل البريد</Link><div className={styles.otp} aria-label="مثال على رمز التحقق"><output>3</output><output>7</output><output><span/></output><output/></div><p className={styles.timer}><ArGlyph name="timer"/>إعادة الإرسال خلال<bdi>00:45</bdi></p></>}
    {scene==="new-password" && <><FixtureField label="كلمة المرور الجديدة" icon="lock" placeholder="••••••••••" eye/><FixtureField index={2} label="تأكيد كلمة المرور" icon="lock" placeholder="••••••••••" eye/></>}
    <button type="button" disabled className={styles.cta}>{action}</button>
    <span className={styles.indicator} aria-hidden="true"/>
  </main>;
}

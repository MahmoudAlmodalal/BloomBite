import Image from "next/image";
import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import { DarkAccountShell, FixtureField, FixtureSwitch, accountRoot, arAccountRoot } from "./dark-account-shell";
import { DarkArAddressGlyph } from "./dark-ar-address-glyph";
import { DarkEnAddressGlyph } from "./dark-en-address-glyph";
import shell from "./dark-account-shell.module.css";
import styles from "./dark-addresses.module.css";

const copy = {
  ar: {
    saved: "العناوين المحفوظة", add: "إضافة عنوان", addNew: "إضافة عنوان جديد", confirm: "تأكيد العنوان", save: "حفظ العنوان", default: "الافتراضي",
    type: "نوع العنوان", setDefault: "تعيين كعنوان افتراضي", map: "رسمة لخريطة تجريبية", globe: "توسيط الخريطة", edit: "تعديل", notice: "هذه أمثلة خيالية للعرض فقط. لا يمكن اختيار أو حفظ عنوان، ولا تستخدم الخريطة موقعك.",
    addresses: [
      ["home", "البيت", "حي المثال، شارع ألف، مبنى ١", "الطابق ٢ • عنوان تجريبي"],
      ["work", "العمل", "حي المثال، شارع باء، مبنى ٢", "مكتب تجريبي ٣"],
      ["family", "بيت الأهل", "حي المثال، شارع جيم، مبنى ٣", "بجانب الساحة التجريبية"],
    ],
    types: [["البيت", 64], ["العمل", 72], ["أخرى", 63]],
    fields: [["الحي والشارع", "حي المثال، شارع ألف"], ["رقم المبنى والطابق", "مبنى ١، الطابق ٢"], ["علامة مميزة (اختياري)", "بجانب الساحة التجريبية"]],
  },
  en: {
    saved: "Saved addresses", add: "Add address", addNew: "Add new address", confirm: "Confirm address", save: "Save address", default: "Default",
    type: "Address type", setDefault: "Set as default address", map: "Illustration of a sample map", globe: "Center map", edit: "Edit", notice: "These are fictional examples for display only. No address can be selected or saved, and the map does not use your location.",
    addresses: [
      ["home", "Home", "Example District, Sample Lane A, Building 1", "Floor 2 · Fictional address"],
      ["work", "Work", "Example District, Sample Lane B, Building 2", "Sample Office 3"],
      ["family", "Family home", "Example District, Sample Lane C, Building 3", "Beside the sample plaza"],
    ],
    types: [["Home", 71], ["Work", 69], ["Other", 72]],
    fields: [["Area & street", "Example District, Sample Lane A"], ["Building & floor", "Building 1 · Floor 2"], ["Landmark (optional)", "Beside the sample plaza"]],
  },
} as const;

type Locale = keyof typeof copy;
const originPaths = { home: "", location: "/location", coverage: "/location/out-of-coverage" } as const;
type Origin = keyof typeof originPaths;
type Query = Promise<{ from?: string | string[] }>;
function parseOrigin(from: string | string[] | undefined): Origin | undefined {
  if (from === "home" || from === "location" || from === "coverage") return from;
}
function query(origin?: Origin) { return origin ? `?from=${origin}` : ""; }

function layout(locale: Locale) {
  const root = locale === "ar" ? arAccountRoot : accountRoot;
  return { text: copy[locale], Glyph: locale === "ar" ? DarkArAddressGlyph : DarkEnAddressGlyph, savedHref: `${root}/addresses` };
}

function DarkSavedAddresses({ locale, origin }: { locale: Locale; origin?: Origin }) {
  const { text, Glyph, savedHref } = layout(locale);
  const back = origin ? `/${locale}/dark${originPaths[origin]}` : undefined;
  return <DarkAccountShell back={back} title={text.saved} locale={locale} rtlBack={<Glyph name="back" />} variant="saved-addresses"
    footer={<button className={`${shell.primary} ${styles.footerIcon}`} type="button" disabled>{text.confirm}<Glyph name="confirm" /></button>}>
    <div className={styles.saved} aria-describedby="fixture-addresses-note">
      <p className="sr-only" id="fixture-addresses-note">{text.notice}</p>
      {text.addresses.map(([kind, title, detail, note], index) => <article key={kind} className={styles.card} data-default={index === 0 || undefined}>
        <span className={styles.radio} aria-hidden="true" />
        <div className={styles.copy}><h2>{title}{index === 0 && <span className={styles.badge}>{text.default}</span>}</h2><p>{detail}</p><small>{note}</small></div>
        <div className={styles.iconStack}><span className={styles.kind}><Glyph name={kind} /></span><button className={styles.edit} type="button" disabled aria-label={`${text.edit} ${title}`}><Glyph name="edit" /></button></div>
      </article>)}
      <Link className={styles.add} href={`${savedHref}/add${query(origin)}`}>{text.addNew}<Glyph name="plus" /></Link>
    </div>
  </DarkAccountShell>;
}

function DarkAddAddress({ locale, origin }: { locale: Locale; origin?: Origin }) {
  const { text, Glyph, savedHref } = layout(locale);
  return <DarkAccountShell title={text.add} locale={locale} back={`${savedHref}${query(origin)}`} rtlBack={<Glyph name="back" />} variant="add-address"
    footer={<button className={shell.primary} type="button" disabled>{text.save}</button>}>
    <div className={styles.addForm} aria-describedby="fixture-add-address-note">
      <p className="sr-only" id="fixture-add-address-note">{text.notice}</p>
      <div className={styles.map}>
        <Image width={350} height={190} src={`/bloombite/account/address-map-dark-${locale}.svg`} alt={text.map} />
        <span className={styles.pin}><Glyph name="mapPin" /></span>
        <button className={styles.globe} disabled type="button" aria-label={text.globe}><Glyph name="globe" /></button>
      </div>
      <section className={styles.types} aria-labelledby="fixture-address-type">
        <h2 id="fixture-address-type">{text.type}</h2>
        <div className={styles.chips}>{text.types.map(([label, width], i) => <button key={label} type="button" aria-pressed={i === 0} disabled style={{ "--chip-width": `${width}px` } as CSSProperties}>{label}</button>)}</div>
      </section>
      {text.fields.map(([label, value], i) => <FixtureField key={label} label={label} value={value} dim={i !== 1} />)}
      <div className={styles.toggle}><span>{text.setDefault}</span><FixtureSwitch label={text.setDefault} checked /></div>
    </div>
  </DarkAccountShell>;
}

async function AddressEntryWithOrigin({ locale, add, searchParams }: { locale: Locale; add: boolean; searchParams: Query }) {
  const origin = parseOrigin((await searchParams).from);
  return add ? <DarkAddAddress locale={locale} origin={origin} /> : <DarkSavedAddresses locale={locale} origin={origin} />;
}

export function DarkAddressEntry({ locale, add = false, searchParams }: { locale: Locale; add?: boolean; searchParams: Query }) {
  const fallback = add ? <DarkAddAddress locale={locale} /> : <DarkSavedAddresses locale={locale} />;
  return <Suspense fallback={fallback}><AddressEntryWithOrigin locale={locale} add={add} searchParams={searchParams} /></Suspense>;
}

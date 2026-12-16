import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { DemoAccountPage, demoAccountRoot, type AccountLocale, type AccountTheme } from "./demo-account-page";
import page from "./demo-account-page.module.css";
import styles from "./demo-addresses.module.css";

const originPaths = { home: "", location: "/location", coverage: "/location/out-of-coverage" } as const;
type Origin = keyof typeof originPaths;
type Query = Promise<{ from?: string | string[] }>;
type AddressProps = { locale: AccountLocale; theme: AccountTheme; map?: boolean };

function AddressPreview({ locale, theme, map = false, origin }: AddressProps & { origin?: Origin }) {
  const ar = locale === "ar";
  const account = demoAccountRoot(locale, theme);
  const root = account.slice(0, -"/account".length);
  const addresses = `${account}/addresses`;
  const query = origin ? `?from=${origin}` : "";
  const back = map ? addresses + query : origin ? root + originPaths[origin] : account;
  const examples = ar ? [
    ["البيت", "حي المثال، شارع ألف، مبنى ١", "الطابق ٢"],
    ["العمل", "حي المثال، شارع باء، مبنى ٢", "المكتب ٣"],
    ["بيت الأهل", "حي المثال، شارع جيم، مبنى ٣", "بجانب الساحة التجريبية"],
  ] : [
    ["Home", "Example District, Sample Lane A, Building 1", "Floor 2"],
    ["Work", "Example District, Sample Lane B, Building 2", "Office 3"],
    ["Family home", "Example District, Sample Lane C, Building 3", "Beside the sample plaza"],
  ];
  const title = map ? (ar ? "معاينة خريطة العنوان" : "Address map preview") : (ar ? "عناوين تجريبية" : "Sample addresses");
  return <DemoAccountPage locale={locale} theme={theme} title={title} back={back} view={map ? "demo-address-map" : "demo-addresses"}>
    <div className={page.notice}><strong>{ar ? "معاينة تجريبية" : "Demo preview"}</strong>{ar ? "العناوين خيالية. لا يمكنك إدخال عنوان أو حفظه، ولا نطلب إذن الموقع." : "These addresses are fictional. You can’t enter or save an address, and the demo doesn’t ask for your location."}</div>
    {map ? <div className={page.columns}>
      <figure className={`${page.panel} ${styles.map}`}>
        <Image src={`/bloombite/account/address-map-dark-${locale}.svg`} alt={ar ? "رسم توضيحي لحي تجريبي" : "Illustration of a fictional neighborhood"} width={350} height={190} />
        <figcaption>{ar ? "هذه خريطة توضيحية ثابتة، ولا تعرض موقعك." : "This is a static illustration. It doesn’t show your location."}</figcaption>
      </figure>
      <section className={page.panel}><h2>{examples[0][0]}</h2><p>{examples[0][1]}</p><p>{examples[0][2]}</p></section>
    </div> : <>
      <ul className={styles.addresses}>{examples.map(([label, address, note], index) => <li className={page.panel} key={label}>
        <div className={styles.label}><span className={page.mark} aria-hidden="true">{ar ? ["١", "٢", "٣"][index] : index + 1}</span><h2>{label}</h2></div><p>{address}</p><p>{note}</p>
      </li>)}</ul>
      <Link className={`${page.action} ${styles.action}`} href={`${addresses}/add${query}`}>{ar ? "معاينة خريطة العنوان" : "Preview address map"}</Link>
    </>}
  </DemoAccountPage>;
}

async function AddressWithOrigin({ searchParams, ...props }: AddressProps & { searchParams: Query }) {
  const { from } = await searchParams;
  const origin = from === "home" || from === "location" || from === "coverage" ? from : undefined;
  return <AddressPreview {...props} origin={origin} />;
}

export function DemoAddresses({ searchParams, ...props }: AddressProps & { searchParams: Query }) {
  return <Suspense fallback={<AddressPreview {...props} />}><AddressWithOrigin searchParams={searchParams} {...props} /></Suspense>;
}

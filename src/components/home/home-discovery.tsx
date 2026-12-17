import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { demoSearchHref, searchCatalog } from "@/lib/demo-search";
import { DiscoveryGlyph } from "./home-discovery-glyph";
import styles from "./home-discovery.module.css";

type Props = { locale?: "ar" | "en"; root?: string };

export function DiscoveryHeading({ title, caption, icon }: { title: string; caption: string; icon: ReactNode }) {
  return (
    <div className={styles.heading}>
      <div className={styles.headingGroup}>
        <span className={styles.headingIcon} aria-hidden="true">{icon}</span>
        <div><h2>{title}</h2><p>{caption}</p></div>
      </div>
    </div>
  );
}

export function DecideForMe({ root = "", locale = "ar" }: Props) {
  const en = locale === "en";
  return (
    <section className={styles.discovery} aria-labelledby="decide-for-me-title">
      <Link className={styles.decide} href={`${root}/categories`}>
        <span className={styles.decideImage}><Image src="/bloombite/home/decide-combo.png" width={60} height={60} alt="" /></span>
        <span className={styles.decideCopy}>
          <strong id="decide-for-me-title">{en ? "Not sure what to eat?" : "مش عارف شو تاكل؟"}</strong>
          <span>{en ? "Explore the demo categories" : "تصفّح الأصناف التجريبية"}</span>
        </span>
        <span className={styles.decideArrow}><DiscoveryGlyph name="decideChevron" /></span>
      </Link>
    </section>
  );
}

const kitchens = [
  { id: "souad", name: { ar: "مطبخ خالتي سعاد", en: "Auntie Suad's Kitchen" }, menu: { ar: "شاورما بيتي • مسخّن رول", en: "Home Shawarma · Musakhan Roll" } },
  { id: "grandma", name: { ar: "بيت الجدة", en: "Grandma's House" }, menu: { ar: "كبسة دجاج • منسف", en: "Chicken Kabsa · Mansaf" } },
] as const;

export function HomeKitchens({ root = "", locale = "ar" }: Props) {
  const en = locale === "en";
  const title = en ? "Home kitchens" : "مطابخ من الحي";
  const pizza = searchCatalog.find((item) => item.id === "vegetable");
  return (
    <section className={`${styles.discovery} ${styles.kitchens}`} aria-label={title}>
      <DiscoveryHeading title={title} caption={en ? "Home-style dishes in the demo" : "أكلات بيتية في القائمة التجريبية"} icon={<DiscoveryGlyph name="kitchen" />} />
      <ul className={styles.kitchenList} aria-label={title} tabIndex={0}>
        {pizza && <li key={pizza.id}>
          <Link className={styles.kitchen} href={demoSearchHref(root, pizza.description[locale])}>
            <span className={styles.kitchenPhoto}><Image src={pizza.photo} fill sizes="(min-width: 1000px) 190px, 160px" alt="" /></span>
            <strong>{pizza.description[locale]}</strong>
            <span className={styles.kitchenMenu}>{pizza.name[locale]}</span>
          </Link>
        </li>}
        {kitchens.map(({ id, name, menu }) => <li key={id}>
          <div className={styles.kitchen}>
            <span className={styles.kitchenPhoto}><Image src={`/bloombite/home/kitchen-${id}.jpg`} fill sizes="(min-width: 1000px) 190px, 160px" alt="" /></span>
            <strong>{name[locale]}</strong>
            <span className={styles.kitchenMenu}>{menu[locale]}</span>
            <small className={styles.preview}>{en ? "Preview only" : "للمعاينة فقط"}</small>
          </div>
        </li>)}
      </ul>
    </section>
  );
}

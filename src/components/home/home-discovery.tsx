import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { DiscoveryGlyph } from "./home-discovery-glyph";
import { HomeGlyph } from "./home-glyph";
import styles from "./home-discovery.module.css";

export function DiscoveryHeading({ title, caption, icon, onSeeAll, locale = "ar" }: {
  title: string;
  caption: string;
  icon: ReactNode;
  locale?: "ar" | "en";
  onSeeAll?: () => void;
}) {
  return (
    <div className={styles.heading}>
      <div className={styles.headingGroup}>
        <span className={styles.headingIcon} aria-hidden="true">{icon}</span>
        <div><h2>{title}</h2><p>{caption}</p></div>
      </div>
      <button className={styles.seeAll} disabled={!onSeeAll} onClick={onSeeAll} type="button">
        {locale === "en" ? "See all" : "عرض الكل"}<HomeGlyph name="back" />
      </button>
    </div>
  );
}

export function DecideForMe({ decideHref, onDecide, locale = "ar" }: { locale?: "ar" | "en"; decideHref?: string; onDecide?: () => void }) {
  const en = locale === "en";
  const content = <>
    <span className={styles.decideImage}><Image src="/bloombite/home/decide-combo.png" width={60} height={60} alt="" /></span>
    <span className={styles.decideCopy}>
      <strong id="decide-for-me-title">{en ? "Not sure what to eat?" : "مش عارف شو تاكل؟"}</strong>
      <span>{en ? "Let us pick for you based on your mood and budget" : "خلّينا نختار عنك حسب مزاجك وميزانيتك"}</span>
    </span>
    <span className={styles.decideArrow}><DiscoveryGlyph name="decideChevron" /></span>
  </>;
  return (
    <section className={styles.discovery} aria-labelledby="decide-for-me-title">
      {decideHref ? <Link className={styles.decide} href={decideHref}>{content}</Link> :
        <button className={styles.decide} type="button" onClick={onDecide} disabled={!onDecide}>{content}</button>}
    </section>
  );
}

const kitchens = [
  { id: "mohammad", name: "مطبخ أم محمد", menu: "مقلوبة • مكرونة بالفرن", rating: "٤٫٩ (٢١٠)" },
  { id: "souad", name: "مطبخ خالتي سعاد", menu: "شاورما بيتي • مسخّن رول", rating: "٤٫٨ (١٥٦)" },
  { id: "grandma", name: "بيت الجدة", menu: "كبسة دجاج • منسف", rating: "٤٫٧ (٩٨)" },
] as const;

type KitchenId = (typeof kitchens)[number]["id"];
const englishKitchens = [
  { id: "mohammad", name: "Um Mohammad's Kitchen", menu: "Maqluba • Baked Pasta", rating: "4.9 (210)" },
  { id: "souad", name: "Auntie Suad's Kitchen", menu: "Home Shawarma • Musakhan Roll", rating: "4.8 (156)" },
  { id: "grandma", name: "Grandma's House", menu: "Chicken Kabsa • Mansaf", rating: "4.7 (98)" },
] as const;

export function HomeKitchens({ onSeeAll, onKitchen, kitchenHref, locale = "ar" }: {
  locale?: "ar" | "en";
  kitchenHref?: string;
  onSeeAll?: () => void;
  onKitchen?: (id: KitchenId) => void;
}) {
  const en = locale === "en";
  const title = en ? "Home kitchens" : "مطابخ من الحي";
  return (
    <section className={`${styles.discovery} ${styles.kitchens}`} aria-label={title}>
      <DiscoveryHeading title={title} caption={en ? "Home-cooked, just like mom's" : "أكل بيتي متل أكل إمك"} locale={locale} icon={<DiscoveryGlyph name="kitchen" />} onSeeAll={onSeeAll} />
      <ul className={styles.kitchenList} aria-label={title} tabIndex={0}>
        {(en ? englishKitchens : kitchens).map(({ id, name, menu, rating }) => {
          const content = <>
            <span className={styles.kitchenPhoto}>
              <Image src={`/bloombite/home/kitchen-${id}.jpg`} fill sizes="(min-width: 1440px) 410px, (min-width: 768px) 30vw, 160px" alt="" />
            </span>
            <strong>{name}</strong>
            <span className={styles.kitchenMenu}>{menu}</span>
            <span className={styles.kitchenRating}><HomeGlyph name="star" /><bdi>{rating}</bdi></span>
          </>;
          return (
            <li key={id} data-kitchen={id}>
              {kitchenHref ? <Link className={styles.kitchen} href={kitchenHref}>{content}</Link> :
                <button className={styles.kitchen} type="button" onClick={onKitchen && (() => onKitchen(id))} disabled={!onKitchen}>{content}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

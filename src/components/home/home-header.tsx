"use client";

import Link from "next/link";
import { useDestination } from "@/components/delivery/destination";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

type HomeHeaderProps = {
  addressHref?: string;
  locale?: "ar" | "en";
  filtersHref?: string;
  hasNotifications?: boolean;
  notificationsHref?: string;
  onAddress?: () => void;
  onNotifications?: () => void;
  onFilters?: () => void;
  onSearch?: () => void;
  searchHref?: string;
};

export function HomeHeader({ addressHref, hasNotifications, onAddress, onNotifications, onFilters, onSearch, searchHref, filtersHref, notificationsHref, locale = "ar" }: HomeHeaderProps) {
  const en = locale === "en";
  const { selection } = useDestination();
  const address = selection ? (en ? "Confirmed pin" : "تم تأكيد الموقع") : (en ? "Choose destination" : "اختر الوجهة");
  const searchLabel = en ? "Search for a restaurant or dish..." : "ابحث عن مطعم أو وجبة...";
  const filterLabel = en ? "Filters" : "الفلترة والترتيب";
  const addressLabel = <>
    <span>{en ? "Delivery address" : "عنوان التوصيل"}</span>
    <strong><HomeGlyph name="pin" /><span>{address}</span>{(addressHref || onAddress) && <HomeGlyph name="down" />}</strong>
  </>;
  return (
    <header className={styles.header} lang={locale} dir={en ? "ltr" : "rtl"}>
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.locationRow}>
        <span className="bb-desktop-brand" dir="ltr">BloomBite</span>
        {addressHref ? <Link className={styles.address} href={addressHref}>{addressLabel}</Link> :
          onAddress ? <button className={styles.address} type="button" onClick={onAddress}>{addressLabel}</button> : <div className={styles.address}>{addressLabel}</div>}
        {notificationsHref ? <Link className={styles.bell} aria-label={en ? "Notifications" : "الإشعارات"} href={notificationsHref}>
          <HomeGlyph name="bell" />{hasNotifications && <span className={styles.dot} aria-hidden="true" />}
        </Link> : <button className={styles.bell} type="button" aria-label={en ? "Notifications" : "الإشعارات"} onClick={onNotifications} disabled={!onNotifications}>
          <HomeGlyph name="bell" />{hasNotifications && <span className={styles.dot} aria-hidden="true" />}
        </button>}
      </div>
      <div className={styles.searchRow}>
        {searchHref ? (
          <Link className={styles.search} href={searchHref}><HomeGlyph name="search" /><span>{searchLabel}</span></Link>
        ) : (
          <button className={styles.search} type="button" onClick={onSearch} disabled={!onSearch}>
            <HomeGlyph name="search" /><span>{searchLabel}</span>
          </button>
        )}
        {filtersHref ? <Link className={styles.filters} aria-label={filterLabel} href={filtersHref}><HomeGlyph name="filter" /></Link> :
          <button className={styles.filters} type="button" aria-label={filterLabel} onClick={onFilters} disabled={!onFilters}><HomeGlyph name="filter" /></button>}
      </div>
    </header>
  );
}

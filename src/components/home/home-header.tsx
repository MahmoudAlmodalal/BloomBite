import Link from "next/link";
import { HomeGlyph } from "./home-glyph";
import styles from "./home.module.css";

type HomeHeaderProps = {
  address: string;
  hasNotifications?: boolean;
  onAddress?: () => void;
  onNotifications?: () => void;
  onFilters?: () => void;
  onSearch?: () => void;
  searchHref?: string;
};

export function HomeHeader({ address, hasNotifications, onAddress, onNotifications, onFilters, onSearch, searchHref }: HomeHeaderProps) {
  return (
    <header className={styles.header} lang="ar" dir="rtl">
      <div className={styles.status} dir="ltr" aria-hidden="true"><span>9:41</span><HomeGlyph name="signal" /></div>
      <div className={styles.locationRow}>
        <button className={styles.address} type="button" onClick={onAddress} disabled={!onAddress}>
          <span>التوصيل إلى</span>
          <strong><HomeGlyph name="pin" /><span>{address}</span><HomeGlyph name="down" /></strong>
        </button>
        <button className={styles.bell} type="button" aria-label="الإشعارات" onClick={onNotifications} disabled={!onNotifications}>
          <HomeGlyph name="bell" />{hasNotifications && <span className={styles.dot} aria-hidden="true" />}
        </button>
      </div>
      <div className={styles.searchRow}>
        {searchHref ? (
          <Link className={styles.search} href={searchHref}><HomeGlyph name="search" />ابحث عن مطعم أو وجبة...</Link>
        ) : (
          <button className={styles.search} type="button" onClick={onSearch} disabled={!onSearch}>
            <HomeGlyph name="search" />ابحث عن مطعم أو وجبة...
          </button>
        )}
        <button className={styles.filters} type="button" aria-label="الفلترة والترتيب" onClick={onFilters} disabled={!onFilters}>
          <HomeGlyph name="filter" />
        </button>
      </div>
    </header>
  );
}

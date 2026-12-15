import Image from "next/image";
import Link from "next/link";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkOrderHeader } from "../orders/dark-order-details";
import { DarkOrdersGlyph } from "../orders/dark-orders-glyph";
import { StatusScreen } from "../status/status-screen";
import status from "../status/status.module.css";
import { accountRoot, arAccountRoot } from "./dark-account-shell";
import { DarkFavoritesGlyph } from "./dark-favorites-glyph";
import { DarkArFavoritesGlyph } from "./dark-ar-favorites-glyph";
import styles from "./dark-favorites.module.css";

type Locale = "ar" | "en";
const restaurants = [
  { name:"Italiano Restaurant",logo:"Italiano",kind:"chef",detail:"Authentic Italian dishes",rating:"4.8 (1,590)",time:"25 - 35 min",dishes:[
    ["Pasta Alfredo","4.7","28.00","account/pasta-alfredo.jpg",131,200],
    ["Margherita Pizza","4.8","22.00","search/napoli.jpg",126.33,200],
    ["Pepperoni Pizza","4.8","25.00","home/offer-pizza.jpg",126.33,200],
  ] },
  { name:"Burger Hub",logo:"Burger Hub",kind:"burger",detail:"Burgers & fast food",rating:"4.7 (2,340)",time:"20 - 30 min",dishes:[
    ["French Fries","4.8 (560)","12.00","account/french-fries.jpg",131,200],
    ["Crispy Chicken Burger","4.7 (890)","24.00","account/crispy-chicken-burger.jpg",131,220],
    ["Classic Burger","4.8 (1,120)","25.00","home/popular-burger.jpg",131,200],
  ] },
] as const;

const arRestaurants = [{"name": "مطعم إيطاليانو", "logo": "Italiano", "kind": "chef", "detail": "أطباق إيطالية أصلية", "rating": "4.8 (1,590)", "time": "25 - 35 دقيقة", "dishes": [["باستا ألفريدو", "4.7", "28.00", "account/pasta-alfredo.jpg", 131, 200], ["بيتزا مارغريتا", "4.8", "22.00", "search/napoli.jpg", 126.33, 200], ["بيتزا بيبروني", "4.8", "25.00", "home/offer-pizza.jpg", 126.33, 200]]}, {"name": "برجر هب", "logo": "Burger Hub", "kind": "burger", "detail": "برجر ووجبات سريعة", "rating": "4.7 (2,340)", "time": "20 - 30 دقيقة", "dishes": [["بطاطس مقلية", "4.8 (560)", "12.00", "account/french-fries.jpg", 131, 200], ["برجر دجاج مقرمش", "4.7 (890)", "24.00", "account/crispy-chicken-burger.jpg", 131, 200], ["برجر كلاسيك", "4.8 (1,120)", "25.00", "home/popular-burger.jpg", 131, 200]]}] as const;

function FavoritesNav({ locale, home }: { locale: Locale; home: string }) { return <CartAwareHomeNav active="account" locale={locale} theme="dark" homeHref={home} cartHref={`${home}/cart`} ordersHref={`${home}/orders`} accountHref={locale === "ar" ? arAccountRoot : accountRoot}/>; }
function FavoriteRestaurant({ restaurant, home, ar }: { restaurant: (typeof restaurants)[number] | (typeof arRestaurants)[number]; home: string; ar: boolean }) {
  const Glyph = ar ? DarkArFavoritesGlyph : DarkFavoritesGlyph;
  const origin = ar ? "?from=favorites" : "";
  return <section className={styles.group} data-kind={restaurant.kind}>
    <Link className={styles.restaurant} href={`${home}/restaurant${origin}`}><span className={styles.logo}><Glyph name={restaurant.kind}/>{restaurant.logo}</span><div><h2>{restaurant.name}<span><Glyph name="verified"/></span></h2><p>{restaurant.detail}</p><small><Glyph name="star"/>{restaurant.rating}<i aria-hidden="true">|</i><Glyph name="clock"/>{restaurant.time}</small></div><span className={styles.open}><Glyph name="chevron"/></span></Link>
    <div className={styles.dishes} tabIndex={0} aria-label={ar ? `وجبات ${restaurant.name}` : `${restaurant.name} dishes`}>{restaurant.dishes.map(([name,rating,price,photo,width,height])=><Link href={`${home}/product${origin}`} className={styles.dish} key={name} style={{ width,minHeight:height }}><span className={styles.photo}><Image src={`/bloombite/${photo}`} alt="" fill sizes="119px"/><span><Glyph name="heart"/></span></span><h3>{name}</h3><span className={styles.rating}>{ar && restaurant.kind === "burger" ? <DarkArFavoritesGlyph name="burgerDishStar" /> : <Glyph name="dishStar"/>}{rating}</span><span className={styles.price}><bdi dir="ltr">{ar && <small>₪</small>}{price}{!ar && <small>₪</small>}</bdi><span><Glyph name="cart"/></span></span></Link>)}</div>
  </section>;
}
export function DarkFavorites({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArFavoritesGlyph : DarkFavoritesGlyph;
  return <div className={styles.screen} data-theme="dark" lang={locale} dir={ar ? "rtl" : "ltr"}><span className={styles.blob} aria-hidden="true"/><DarkOrderHeader title={ar ? "المفضلة" : "Favorites"} locale={locale} back={ar ? arAccountRoot : accountRoot} rtlBack={ar ? <DarkArFavoritesGlyph name="back" /> : undefined}/>
    <div className={styles.search}><div><Glyph name="search"/><span aria-hidden="true"/><input type="search" readOnly placeholder={ar ? "شو نفسك تاكل؟" : "What are you craving?"} aria-label={ar ? "شو نفسك تاكل؟" : "What are you craving?"}/><Glyph name="mic"/></div></div>
    <main className={styles.scroll} tabIndex={0}>{(ar ? arRestaurants : restaurants).map(restaurant=><FavoriteRestaurant key={restaurant.name} restaurant={restaurant} home={home} ar={ar}/>)}</main>
    <div className={styles.bottom}><FavoritesNav locale={locale} home={home}/></div>
  </div>;
}
export function DarkFavoritesEmpty({ locale = "en" }: { locale?: Locale } = {}) {
  const ar = locale === "ar";
  const home = ar ? "/ar/dark" : "/en/dark";
  const Glyph = ar ? DarkArFavoritesGlyph : DarkFavoritesGlyph;
  return <StatusScreen variant="empty-favorites" theme="dark" locale={locale} title={ar ? "المفضلة" : "Favorites"} backHref={`${ar ? arAccountRoot : accountRoot}/favorites`} backIcon={ar ? <DarkArFavoritesGlyph name="emptyBack" /> : <DarkOrdersGlyph name="back"/>} visual={<Glyph name="emptyHeart"/>} heading={ar ? "ما في مفضلة لسا" : "No favorites yet"} description={ar ? "اضغط على القلب بجانب أي وجبة أو مطعم عشان تحفظه هون وترجعله بسرعة." : "Tap the heart next to any meal or restaurant to save it here for quick access."} footer={<FavoritesNav locale={locale} home={home}/>}>
    <Link className={status.emptyCta} href={`${home}/categories${ar ? "?from=favorites-empty" : ""}`}>{ar ? "اكتشف الوجبات" : "Discover meals"}</Link>
  </StatusScreen>;
}

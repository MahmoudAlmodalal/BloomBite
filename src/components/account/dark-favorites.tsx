import Image from "next/image";
import Link from "next/link";
import { CartAwareHomeNav } from "../home/cart-aware-home-nav";
import { DarkOrderHeader } from "../orders/dark-order-details";
import { DarkOrdersGlyph } from "../orders/dark-orders-glyph";
import { StatusScreen } from "../status/status-screen";
import status from "../status/status.module.css";
import { accountRoot } from "./dark-account-shell";
import { DarkFavoritesGlyph as Glyph } from "./dark-favorites-glyph";
import styles from "./dark-favorites.module.css";

const home = "/en/dark";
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

function FavoritesNav() { return <CartAwareHomeNav active="account" locale="en" theme="dark" homeHref={home} cartHref={`${home}/cart`} ordersHref={`${home}/orders`} accountHref={accountRoot}/>; }
function FavoriteRestaurant({ restaurant }: { restaurant: (typeof restaurants)[number] }) {
  return <section className={styles.group} data-kind={restaurant.kind}>
    <Link className={styles.restaurant} href={`${home}/restaurant`}><span className={styles.logo}><Glyph name={restaurant.kind}/>{restaurant.logo}</span><div><h2>{restaurant.name}<span><Glyph name="verified"/></span></h2><p>{restaurant.detail}</p><small><Glyph name="star"/>{restaurant.rating}<i aria-hidden="true">|</i><Glyph name="clock"/>{restaurant.time}</small></div><span className={styles.open}><Glyph name="chevron"/></span></Link>
    <div className={styles.dishes} tabIndex={0} aria-label={`${restaurant.name} dishes`}>{restaurant.dishes.map(([name,rating,price,photo,width,height])=><Link href={`${home}/product`} className={styles.dish} key={name} style={{ width,minHeight:height }}><span className={styles.photo}><Image src={`/bloombite/${photo}`} alt="" fill sizes="119px"/><span><Glyph name="heart"/></span></span><h3>{name}</h3><span className={styles.rating}><Glyph name="dishStar"/>{rating}</span><span className={styles.price}><bdi>{price}<small>₪</small></bdi><span><Glyph name="cart"/></span></span></Link>)}</div>
  </section>;
}
export function DarkFavorites() {
  return <div className={styles.screen} data-theme="dark" lang="en" dir="ltr"><span className={styles.blob} aria-hidden="true"/><DarkOrderHeader title="Favorites" back={accountRoot}/>
    <div className={styles.search}><div><Glyph name="search"/><span aria-hidden="true"/><input type="search" readOnly placeholder="What are you craving?" aria-label="What are you craving?"/><Glyph name="mic"/></div></div>
    <main className={styles.scroll} tabIndex={0}>{restaurants.map(restaurant=><FavoriteRestaurant key={restaurant.name} restaurant={restaurant}/>)}</main>
    <div className={styles.bottom}><FavoritesNav/></div>
  </div>;
}
export function DarkFavoritesEmpty() {
  return <StatusScreen variant="empty-favorites" theme="dark" locale="en" title="Favorites" backHref={`${accountRoot}/favorites`} backIcon={<DarkOrdersGlyph name="back"/>} visual={<Glyph name="emptyHeart"/>} heading="No favorites yet" description="Tap the heart next to any meal or restaurant to save it here for quick access." footer={<FavoritesNav/>}>
    <Link className={status.emptyCta} href={`${home}/categories`}>Discover meals</Link>
  </StatusScreen>;
}

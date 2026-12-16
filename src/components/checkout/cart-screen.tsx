"use client";

import Image from "next/image";
import Link from "next/link";
import { cartTotals, demoCartScope, setCartQuantity, useDemoCart, type CartItem } from "@/lib/demo-cart";
import { pizzaDescription } from "@/lib/demo-pizza";
import { quickPicks } from "@/lib/demo-quick-picks";
import { CartGlyph } from "./cart-glyph";
import { Amount, CartSummary } from "./cart-summary";
import { EmptyCartScreen } from "./empty-cart-screen";
import { CheckoutShell } from "./checkout-shell";
import styles from "./cart.module.css";

const restaurantInfo = {
  ar: {
    pizza: { title: "مطعم إيطاليانو", logo: "Italiano", glyph: "chef", name: "بيتزا مارغريتا", url: "/bloombite/search/napoli.jpg" },
    burger: { title: "برجر هب", logo: "Burger Hub", glyph: "burger", name: quickPicks.burger.name.ar, url: quickPicks.burger.photo },
    pasta: { title: "من الأكثر طلبًا", logo: "BloomBite", glyph: "chef", name: quickPicks.pasta.name.ar, url: quickPicks.pasta.photo },
  },
  en: {
    pizza: { title: "Italiano Restaurant", logo: "Italiano", glyph: "chef", name: "Margherita Pizza", url: "/bloombite/search/napoli.jpg" },
    burger: { title: "Burger Hub", logo: "Burger Hub", glyph: "burger", name: quickPicks.burger.name.en, url: quickPicks.burger.photo },
    pasta: { title: "From Most ordered", logo: "BloomBite", glyph: "chef", name: quickPicks.pasta.name.en, url: quickPicks.pasta.photo },
  },
} as const;

function CartGroup({ kind, items, locale, theme }: { kind: CartItem["kind"]; items: readonly CartItem[]; locale: "ar" | "en"; theme: "light" | "dark" }) {
  if (!items.length) return null;
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const { title, logo, glyph, name, url } = restaurantInfo[locale][kind];
  return (
    <section className={styles.group} aria-label={title}>
      <h2>
        <span className={styles.logo} data-kind={kind}><CartGlyph arDark={arDark} name={glyph} />{logo}</span>
        {title}{kind !== "pasta" && <span className={styles.verified}><CartGlyph arDark={arDark} name="verified" /></span>}
      </h2>
      {items.map((item) => {
        const description = item.kind === "pizza" ? pizzaDescription(item.id, locale) ?? item.description : quickPicks[item.kind].description[locale];
        return (
        <article className={styles.item} key={item.id}>
          <span className={styles.photo}><Image src={url} sizes="76px" fill alt="" /></span>
          <div className={styles.itemCopy}><h3>{name}</h3>{description && <p>{description}</p>}<Amount amount={item.unitPrice * item.quantity} /></div>
          <div className={styles.qty} aria-label={en ? `Quantity of ${name}` : `كمية ${name}`}>
            <button type="button" aria-label={en ? `Increase quantity of ${name}` : `زيادة كمية ${name}`} onClick={() => setCartQuantity(item.id, 1, demoCartScope(locale, theme))}><CartGlyph arDark={arDark} name="plus" /></button>
            <output>{item.quantity}</output>
            <button type="button" aria-label={en ? `Decrease quantity of ${name}` : `تقليل كمية ${name}`} onClick={() => setCartQuantity(item.id, -1, demoCartScope(locale, theme))}><CartGlyph arDark={arDark} name="minus" /></button>
          </div>
        </article>
        );
      })}
    </section>
  );
}

export function CartScreen({ checkoutHref, locale = "ar", theme = "light" }: { theme?: "light" | "dark"; checkoutHref?: string; locale?: "ar" | "en" }) {
  const en = locale === "en";
  const dark = theme === "dark";
  const arDark = dark && !en;
  const items = useDemoCart(demoCartScope(locale, theme));
  if (!items.length) return <EmptyCartScreen locale={locale} theme={theme} />;
  const action = <>{en ? "Continue to payment" : "متابعة الدفع"}<span className={styles.continueArrow}><CartGlyph arDark={arDark} name="next" /></span></>;
  return (
    <CheckoutShell title={en ? "Cart" : "السلة"} step={1} backHref={en ? (dark ? "/en/dark" : "/en") : arDark ? "/ar/dark" : "/"} lang={locale} theme={theme} summary={<CartSummary arDark={arDark} locale={locale} {...cartTotals(items)} />} action={checkoutHref ? <Link className={styles.primary} href={checkoutHref}>{action}</Link> : <button className={styles.primary} type="button" disabled>{action}</button>}>
      {(["pizza", "burger", "pasta"] as const).map((kind) => <CartGroup key={kind} kind={kind} locale={locale} theme={theme} items={items.filter((item) => item.kind === kind)} />)}
      {dark ? <button className={styles.coupon} type="button" disabled><span className={styles.couponIcon}><CartGlyph arDark={arDark} name="coupon" /></span><strong>{en ? "Have a coupon?" : "لديك كوبون خصم؟"}</strong><CartGlyph arDark={arDark} name="chevron" /></button> : <Link className={styles.coupon} href={en ? "/en/cart/coupons" : "/cart/coupons"}>
        <span className={styles.couponIcon}><CartGlyph arDark={arDark} name="coupon" /></span>
        <strong>{en ? "Have a coupon?" : "لديك كوبون خصم؟"}</strong>
        <CartGlyph arDark={arDark} name="chevron" />
      </Link>}
      <aside className={styles.desktopNote}>
        <div><strong>{en ? "Want to add something?" : "بدك تضيف شي للسلة؟"}</strong><p>{en ? "Browse categories and keep your current cart." : "تصفّح الأصناف ومحتويات سلتك بتضل موجودة."}</p></div>
        <Link href={en ? (dark ? "/en/dark/categories" : "/en/categories") : (dark ? "/ar/dark/categories" : "/categories")}>{en ? "Browse categories" : "تصفّح الأصناف"}<CartGlyph arDark={arDark} name="chevron" /></Link>
      </aside>
    </CheckoutShell>
  );
}

"use client";

import Image from "next/image";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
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

const cartKinds = ["pizza", "burger", "pasta"] as const;

function CartGroup({ kind, items, locale, theme, onDecrease, bindQuantityFocus }: {
  kind: CartItem["kind"]; items: readonly CartItem[]; locale: "ar" | "en"; theme: "light" | "dark";
  onDecrease: (item: CartItem, event: MouseEvent<HTMLButtonElement>) => void;
  bindQuantityFocus: (id: string, button: HTMLButtonElement | null) => void;
}) {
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
        const removesItem = item.quantity === 1;
        const decreaseLabel = removesItem ? (en ? `Remove ${name} from cart` : `إزالة ${name} من السلة`) : (en ? `Decrease quantity of ${name}` : `تقليل كمية ${name}`);
        return (
        <article className={styles.item} key={item.id}>
          <span className={styles.photo}><Image src={url} sizes="(min-width: 1200px) clamp(92px, 7vw, 152px), (min-width: 768px) 94px, 76px" fill alt="" /></span>
          <div className={styles.itemCopy}><h3>{name}</h3>{description && <p>{description}</p>}<Amount amount={item.unitPrice * item.quantity} /></div>
          <div className={styles.qty} role="group" aria-label={en ? `Quantity of ${name}` : `كمية ${name}`}>
            <button type="button" ref={(button) => bindQuantityFocus(item.id, button)} aria-label={en ? `Increase quantity of ${name}` : `زيادة كمية ${name}`} onClick={() => setCartQuantity(item.id, 1, demoCartScope(locale, theme))}><CartGlyph arDark={arDark} name="plus" /></button>
            <output>{item.quantity}</output>
            <button type="button" aria-label={decreaseLabel} onClick={(event) => onDecrease(item, event)}>
              {removesItem ? <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M2.5 4h11M6 4V2.5h4V4m2.5 0-.7 9H4.2l-.7-9M6.75 6.5v4m2.5-4v4" stroke="#ec0800" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg> : <CartGlyph arDark={arDark} name="minus" />}
            </button>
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
  const scope = demoCartScope(locale, theme);
  const items = useDemoCart(scope);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  const browseLink = useRef<HTMLAnchorElement>(null);
  // Undefined is normal rendering; null means the cart lost its last item.
  const pendingFocus = useRef<string | null | undefined>(undefined);
  const [feedback, setFeedback] = useState("");

  function bindQuantityFocus(id: string, button: HTMLButtonElement | null) {
    if (button) controls.current.set(id, button);
    else controls.current.delete(id);
  }

  function decrease(item: CartItem, event: MouseEvent<HTMLButtonElement>) {
    if (item.quantity === 1) {
      const ordered = cartKinds.flatMap((kind) => items.filter((candidate) => candidate.kind === kind));
      const index = ordered.findIndex(({ id }) => id === item.id);
      const adjacent = ordered[index + 1] ?? ordered[index - 1];
      if (event.detail === 0 || event.currentTarget.matches(":focus-visible")) pendingFocus.current = adjacent?.id ?? null;
      const name = restaurantInfo[locale][item.kind].name;
      setFeedback(en ? `Removed ${name}. ${items.length - 1} item types left.` : `تمت إزالة ${name}. الأصناف المتبقية: ${items.length - 1}.`);
    }
    setCartQuantity(item.id, -1, scope);
  }

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === undefined) return;
    const target = id === null ? browseLink.current : controls.current.get(id);
    pendingFocus.current = undefined;
    target?.scrollIntoView({ block: "nearest" });
    target?.focus({ preventScroll: true });
  }, [items]);

  const action = <>{en ? "Continue to payment" : "متابعة الدفع"}<span className={styles.continueArrow}><CartGlyph arDark={arDark} name="next" /></span></>;
  return <>
    <span className="sr-only" lang={locale} role="status">{feedback}</span>
    {!items.length ? <EmptyCartScreen locale={locale} theme={theme} browseRef={browseLink} /> : <CheckoutShell title={en ? "Cart" : "السلة"} step={1} backHref={en ? (dark ? "/en/dark" : "/en") : arDark ? "/ar/dark" : "/"} lang={locale} theme={theme} summary={<CartSummary arDark={arDark} locale={locale} {...cartTotals(items)} />} action={checkoutHref ? <Link className={styles.primary} href={checkoutHref}>{action}</Link> : <button className={styles.primary} type="button" disabled>{action}</button>}>
      {cartKinds.map((kind) => <CartGroup key={kind} kind={kind} locale={locale} theme={theme} items={items.filter((item) => item.kind === kind)} onDecrease={decrease} bindQuantityFocus={bindQuantityFocus} />)}
      <Link className={styles.coupon} href={dark ? `/${locale}/dark/account/coupons?from=cart` : en ? "/en/cart/coupons" : "/cart/coupons"}>
        <span className={styles.couponIcon}><CartGlyph arDark={arDark} name="coupon" /></span>
        <span className={styles.couponCopy}><strong>{en ? "Offers & coupons" : "العروض والكوبونات"}</strong><small>{en ? "Browse available codes" : "تصفّح الأكواد المتاحة"}</small></span>
        <CartGlyph arDark={arDark} name="chevron" />
      </Link>
      <aside className={styles.desktopNote}>
        <div><strong>{en ? "Want to add something?" : "بدك تضيف شي للسلة؟"}</strong><p>{en ? "Browse categories and keep your current cart." : "تصفّح الأصناف ومحتويات سلتك بتضل موجودة."}</p></div>
        <Link href={en ? (dark ? "/en/dark/categories" : "/en/categories") : (dark ? "/ar/dark/categories" : "/categories")}>{en ? "Browse categories" : "تصفّح الأصناف"}<CartGlyph arDark={arDark} name="chevron" /></Link>
      </aside>
    </CheckoutShell>}
  </>;
}

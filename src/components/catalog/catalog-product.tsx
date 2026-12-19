"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Product } from "@/lib/catalog";
import { RequestError, type Session } from "@/components/identity/api";
import {
  addGuestLine,
  combineLines,
  configuredLine,
  createMutationId,
  detectCustomerSession,
  formatRestaurantSlug,
  lineKey,
  loadServerCart,
  payloadKey,
  replaceEditedLine,
  replaceGuestCart,
  saveServerCart,
  toCartInputs,
  updateGuestLine,
  useGuestCart,
  type CartInput,
  type CartLine,
  type PendingCartMutation,
  type ServerCart,
} from "@/lib/live-cart";
import { Availability, CatalogImage } from "./catalog-menu";
import styles from "./catalog-menu.module.css";

type Props = {
  product: Product;
  lang: "ar" | "en";
  root: string;
  slug: string;
  back: string;
  alternate: string;
  restaurant: string;
};

function minorUnits(value: string) {
  return Number(value.replace(".", ""));
}

type ChoiceProps = {
  group: Product["groups"][number];
  lang: Props["lang"];
  currency: string;
  selected: string[];
  onChange: (selection: string[]) => void;
};

function Choices({ group, lang, currency, selected, onChange }: ChoiceProps) {
  const en = lang === "en";
  const single = group.min === 1 && group.max === 1;
  const remaining = group.min - selected.length;
  const limit = !single && selected.length >= group.max;
  const bounds = group.min === group.max ? group.max : `${group.min}–${group.max}`;
  return (
    <fieldset className={styles.options} aria-describedby={group.id}>
      <legend>{group.name[lang]}</legend>
      <p id={group.id} aria-live="polite">
        {remaining > 0 ? (en ? `Choose ${remaining} more` : `اختر ${remaining} إضافي`) :
          limit ? (en ? "Selection limit reached" : "بلغت الحد الأقصى للاختيارات") :
            (en ? `Choose ${bounds}` : `اختر ${bounds}`)}
      </p>
      {group.choices.map(choice => {
        const checked = selected.includes(choice.id);
        return (
          <label key={choice.id}>
            <input type={single ? "radio" : "checkbox"} name={group.id} checked={checked}
              disabled={!choice.available || (limit && !checked)}
              onChange={() => onChange(single ? [choice.id] : checked
                ? selected.filter(id => id !== choice.id) : [...selected, choice.id])} />
            <span>{choice.name[lang]}</span>
            {!choice.available ? <span>{en ? "Unavailable" : "غير متاح"}</span> :
              choice.delta !== "0.00" && <bdi dir="ltr">+{choice.delta} {currency}</bdi>}
          </label>
        );
      })}
    </fieldset>
  );
}

function prefillFromLine(product: Product, line: CartLine): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const group of product.groups) {
    const allowed = new Set(group.choices.filter(choice => choice.available).map(choice => choice.id));
    const picks = line.selections
      .filter(sel => sel.group_id === group.id && allowed.has(sel.choice_id))
      .map(sel => sel.choice_id);
    if (picks.length > 0) next[group.id] = picks;
  }
  return next;
}

export function CatalogProduct({ product, lang, root, slug, back, alternate, restaurant }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editKey = searchParams.get("edit");
  const guestCart = useGuestCart();

  const [sessionState, setSessionState] = useState<"loading" | "guest" | "customer">("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [serverCart, setServerCart] = useState<ServerCart | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const pendingMutationRef = useRef<PendingCartMutation | null>(null);
  const prefilledForRef = useRef<string | null>(null);

  const en = lang === "en";
  const { amount, currency } = product.price;

  const initSeqRef = useRef(0);

  const loadAccountState = useCallback(async (resetFeedback = true) => {
    const seq = ++initSeqRef.current;
    if (resetFeedback) {
      setError(null);
      setLoadFailed(false);
    }
    let customer: Session | null = null;
    try {
      customer = await detectCustomerSession();
      if (seq !== initSeqRef.current) return;
      if (customer) {
        setSession(customer);
        const cart = await loadServerCart();
        if (seq !== initSeqRef.current) return;
        setServerCart(cart);
        setLoadFailed(false);
        setSessionState("customer");
      } else {
        setSession(null);
        setServerCart(null);
        setLoadFailed(false);
        setSessionState("guest");
      }
    } catch {
      if (seq !== initSeqRef.current) return;
      if (customer) {
        setSessionState("customer");
        setLoadFailed(true);
        setError(en ? "Could not load your account cart. Try again." : "تعذر تحميل سلة حسابك. حاول مرة أخرى.");
      } else {
        setSessionState("guest");
        setError(en ? "Could not load your account cart. Try reloading." : "تعذر تحميل سلة حسابك. حاول إعادة التحميل.");
      }
    }
  }, [en]);

  useEffect(() => {
    const seqRef = initSeqRef;
    const seq = ++seqRef.current;
    let customer: Session | null = null;
    async function init() {
      try {
        customer = await detectCustomerSession();
        if (seq !== seqRef.current) return;
        if (customer) {
          setSession(customer);
          const cart = await loadServerCart();
          if (seq !== seqRef.current) return;
          setServerCart(cart);
          setLoadFailed(false);
          setSessionState("customer");
        } else {
          setSession(null);
          setServerCart(null);
          setLoadFailed(false);
          setSessionState("guest");
        }
      } catch {
        if (seq !== seqRef.current) return;
        if (customer) {
          setSessionState("customer");
          setLoadFailed(true);
          setError(en ? "Could not load your account cart. Try again." : "تعذر تحميل سلة حسابك. حاول مرة أخرى.");
        } else {
          setSessionState("guest");
          setError(en ? "Could not load your account cart. Try reloading." : "تعذر تحميل سلة حسابك. حاول إعادة التحميل.");
        }
      }
    }
    void init();
    return () => { seqRef.current += 1; };
  }, [en]);

  const activeCart = sessionState === "customer" ? (serverCart?.lines ?? []) : guestCart;
  const editingLine = editKey && sessionState !== "loading"
    ? activeCart.find(line => lineKey(line) === editKey && line.restaurant_id === product.restaurant_id && line.item_id === product.id) ?? null
    : null;

  useEffect(() => {
    if (!editKey || !editingLine || prefilledForRef.current === editKey) return;
    prefilledForRef.current = editKey;
    setSelected(prefillFromLine(product, editingLine));
    setQuantity(Math.min(99, Math.max(1, editingLine.quantity)));
  }, [editKey, editingLine, product]);

  let unitPrice = minorUnits(amount);
  for (const group of product.groups) {
    for (const choice of group.choices) {
      if (selected[group.id]?.includes(choice.id)) unitPrice += minorUnits(choice.delta);
    }
  }
  const cents = unitPrice * quantity;
  const total = Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
  const { open, paused, in_stock } = product.availability;
  const ready = open && !paused && in_stock && product.groups.every(g => (selected[g.id]?.length ?? 0) >= g.min);
  const differentRestaurant = activeCart.length > 0 && (
    activeCart[0].restaurant_id !== product.restaurant_id || activeCart[0].currency !== currency
  );
  const currentItemCount = activeCart.reduce((sum, item) => sum + item.quantity, 0);
  const currentRestaurantName = activeCart[0] ? formatRestaurantSlug(activeCart[0].restaurant_slug) : "";

  function getOrCreateMutation(kind: string, lines: CartInput[]): PendingCartMutation {
    if (!serverCart) throw new Error("missing_cart");
    const key = payloadKey(kind, lines);
    const existing = pendingMutationRef.current;
    if (existing && existing.revision === serverCart.revision && existing.key === key) {
      return existing;
    }
    const created: PendingCartMutation = {
      revision: serverCart.revision,
      mutation_id: createMutationId(),
      lines,
      key,
    };
    pendingMutationRef.current = created;
    return created;
  }

  async function reloadServerCart() {
    setSaving(true);
    setError(null);
    setStaleConflict(false);
    pendingMutationRef.current = null;
    try {
      const cart = await loadServerCart();
      setServerCart(cart);
    } catch {
      setError(en ? "Could not reload your cart. Try again." : "تعذر تحديث سلتك. حاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  }

  function handleMutationError(cause: unknown) {
    if (cause instanceof RequestError && cause.status === 409 && cause.message === "stale_cart") {
      setStaleConflict(true);
      setError(en
        ? "Your cart was updated on another device. Reload your cart before continuing."
        : "تم تحديث سلتك على جهاز آخر. حدّث السلة قبل المتابعة.");
      return;
    }
    if (cause instanceof RequestError && (cause.status === 401 || cause.status === 403)) {
      setError(en ? "Please sign in again to update your cart." : "يرجى تسجيل الدخول مجددًا لتحديث سلتك.");
      return;
    }
    const message = cause instanceof Error ? cause.message : "";
    if (message === "limit") {
      setError(en ? "Maximum quantity is 99." : "الحد الأقصى للكمية هو 99.");
      return;
    }
    if (message === "incompatible") {
      setError(en
        ? "Your cart has items from another restaurant. Confirm replacement or clear it first."
        : "تحتوي سلتك على أصناف من مطعم آخر. أكد الاستبدال أو أفرغها أولًا.");
      return;
    }
    setError(en ? "Could not validate your selection. Try again." : "تعذر التحقق من اختياراتك. حاول مرة أخرى.");
  }

  async function submitLine(mode: "add" | "edit" | "replace") {
    setSaving(true);
    setError(null);
    setStaleConflict(false);
    try {
      const line = configuredLine(product, slug, selected, quantity, total);
      if (sessionState === "customer") {
        if (!session || !serverCart) {
          setLoadFailed(true);
          setError(en ? "Could not load your account cart. Try again." : "تعذر تحميل سلة حسابك. حاول مرة أخرى.");
          return;
        }
        let nextLines: CartInput[];
        if (mode === "replace") {
          nextLines = toCartInputs([line]);
        } else if (mode === "edit" && editingLine && editKey) {
          const updated = replaceEditedLine(serverCart.lines, editKey, line);
          if (!updated.ok) throw new Error(updated.reason);
          nextLines = updated.lines;
        } else {
          const combined = combineLines(serverCart.lines, line);
          if (!combined.ok) throw new Error(combined.reason);
          nextLines = combined.lines;
        }
        const mutation = getOrCreateMutation(mode, nextLines);
        const saved = await saveServerCart(mutation);
        pendingMutationRef.current = null;
        setServerCart(saved);
        setConfirmReplace(false);
        router.push(root + "/cart");
        return;
      }

      if (mode === "replace") {
        await replaceGuestCart(line);
      } else if (mode === "edit" && editingLine && editKey) {
        await updateGuestLine(guestCart, editKey, line);
      } else {
        await addGuestLine(guestCart, line);
      }
      setConfirmReplace(false);
      router.push(root + "/cart");
    } catch (cause) {
      handleMutationError(cause);
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit() {
    if (editingLine) {
      await submitLine("edit");
      return;
    }
    if (differentRestaurant) {
      setConfirmReplace(true);
      setError(null);
      return;
    }
    await submitLine("add");
  }

  return (
    <main className={styles.menu} data-dish-id={product.id}>
      <nav className={styles.nav}>
        <Link href={back} prefetch={false}>
          <span aria-hidden="true">{en ? "←" : "→"}</span> {en ? "Back to menu" : "العودة إلى القائمة"}
        </Link>
        <Link href={alternate} lang={en ? "ar" : "en"} prefetch={false}>{en ? "العربية" : "English"}</Link>
      </nav>
      <div className={styles.product}>
        <CatalogImage className={styles.hero} src={product.image_url} alt="" />
        <div>
          <p>{restaurant}</p>
          <h1>{product.name[lang]}</h1>
          <Availability en={en} {...product.availability} />
          <p>{product.description[lang]}</p>
          <bdi className={styles.price} dir="ltr">{amount} {currency}</bdi>
          {product.groups.map(group => (
            <Choices key={group.id} group={group} lang={lang} currency={currency}
              selected={selected[group.id] ?? []}
              onChange={ids => setSelected({ ...selected, [group.id]: ids })} />
          ))}
          <div className={styles.row}>
            <strong>{en ? "Quantity" : "الكمية"}</strong>
            <div className={styles.quantity}>
              <button type="button" disabled={quantity === 1} aria-label={en ? "Decrease quantity" : "تقليل الكمية"}
                onClick={() => setQuantity(quantity - 1)}>−</button>
              <span>{quantity}</span>
              <button type="button" disabled={quantity === 99} aria-label={en ? "Increase quantity" : "زيادة الكمية"}
                onClick={() => setQuantity(quantity + 1)}>+</button>
            </div>
          </div>
          <div className={styles.row}>
            <strong>{en ? "Total" : "المجموع"}</strong>
            <output dir="ltr" aria-label={en ? "Total" : "المجموع"}>{total} {currency}</output>
          </div>
          <button className={styles.buy} type="button" disabled={!ready || saving || sessionState === "loading" || loadFailed || (sessionState === "customer" && !serverCart)} onClick={onSubmit}>
            {editingLine
              ? (en ? "Update cart" : "تحديث السلة")
              : (en ? "Add to cart" : "أضف إلى السلة")}
          </button>
          {editingLine && (
            <p><Link href={root + "/cart"}>{en ? "Cancel editing" : "إلغاء التعديل"}</Link></p>
          )}
          {confirmReplace && (
            <section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="replace-cart-title"
              aria-describedby="replace-cart-desc"
              style={{
                marginTop: 12,
                padding: 16,
                borderRadius: 16,
                border: "1px solid var(--bb-border-default)",
                background: "var(--bb-surface-card)",
              }}
            >
              <h2 id="replace-cart-title" style={{ margin: "0 0 8px", fontSize: 18 }}>
                {en ? "Replace your cart?" : "هل تريد استبدال سلتك؟"}
              </h2>
              <p id="replace-cart-desc" style={{ margin: "0 0 12px" }}>
                {en
                  ? `Your cart currently has ${currentItemCount} item(s) from ${currentRestaurantName}. Adding ${product.name.en} from ${restaurant} will replace your current cart.`
                  : `تحتوي سلتك حاليًا على ${currentItemCount} صنف من ${currentRestaurantName}. إضافة ${product.name.ar} من ${restaurant} ستستبدل سلتك الحالية.`}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmReplace(false)}
                  style={{
                    minHeight: 44,
                    padding: "8px 18px",
                    borderRadius: 24,
                    border: "1px solid var(--bb-border-default)",
                    background: "var(--bb-surface-card)",
                    cursor: "pointer",
                  }}
                >
                  {en ? "Cancel" : "إلغاء"}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submitLine("replace")}
                  style={{
                    minHeight: 44,
                    padding: "8px 18px",
                    borderRadius: 24,
                    border: "none",
                    background: "var(--bb-background-inverse)",
                    color: "var(--bb-background-default)",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {en ? "Replace cart" : "استبدال السلة"}
                </button>
              </div>
            </section>
          )}
          {error && (
            <div role="alert" style={{ marginTop: 12 }}>
              <p>{error}</p>
              {staleConflict && (
                <button className={styles.retry} type="button" disabled={saving} onClick={() => void reloadServerCart()}>
                  {en ? "Reload cart" : "تحديث السلة"}
                </button>
              )}
              {loadFailed && !staleConflict && (
                <button className={styles.retry} type="button" disabled={saving} onClick={() => void loadAccountState()}>
                  {en ? "Retry" : "إعادة المحاولة"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

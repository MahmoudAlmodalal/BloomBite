"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { parsePreview } from "@/lib/qa-preview";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { appRoot, RequestError, type Session } from "@/components/identity/api";
import {
  clearGuestCart,
  clearPendingGuestImport,
  createMutationId,
  detectCustomerSession,
  formatRestaurantSlug,
  lineKey,
  loadServerCart,
  mergeCartLines,
  payloadKey,
  readPendingGuestImport,
  removeGuestLine,
  sameRestaurant,
  saveServerCart,
  setGuestLineQuantity,
  subtotal,
  toCartInputs,
  useGuestCart,
  writePendingGuestImport,
  type CartInput,
  type CartLine,
  type PendingCartMutation,
  type PendingGuestImport,
  type ServerCart,
} from "@/lib/live-cart";
import { CartScreen as PreviewCart } from "./cart-screen";
import styles from "../catalog/catalog-menu.module.css";

type Props = {
  locale?: "ar" | "en";
  theme?: "light" | "dark";
};

function CartLinesList({
  lines,
  locale,
  root,
  editable,
  busy,
  onQuantity,
  onRemove,
}: {
  lines: CartLine[];
  locale: "ar" | "en";
  root: string;
  editable: boolean;
  busy: boolean;
  onQuantity?: (key: string, nextQuantity: number) => void;
  onRemove?: (key: string) => void;
}) {
  const en = locale === "en";
  return (
    <div>
      {lines.map(line => {
        const key = lineKey(line);
        const editHref = `${root}/restaurants/${encodeURIComponent(line.restaurant_slug)}?dish=${encodeURIComponent(line.item_id)}&edit=${encodeURIComponent(key)}`;
        return (
          <article
            key={key}
            style={{
              padding: "14px 16px",
              marginBottom: 12,
              borderRadius: 16,
              border: "1px solid var(--bb-border-default)",
              background: "var(--bb-surface-card)",
            }}
          >
            <h2 style={{ margin: "0 0 6px", fontSize: 18 }}>
              {line.quantity} × {line.name[locale]}
            </h2>
            {line.choice_names.length > 0 && (
              <p style={{ margin: "0 0 6px" }}>{line.choice_names.map(name => name[locale]).join(" · ")}</p>
            )}
            <bdi dir="ltr">{line.amount} {line.currency}</bdi>
            {editable && onQuantity && onRemove && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                  marginTop: 12,
                }}
              >
                <div className={styles.quantity} role="group" aria-label={line.name[locale]}>
                  <button
                    type="button"
                    disabled={busy || line.quantity <= 1}
                    aria-label={en ? "Decrease quantity" : "تقليل الكمية"}
                    onClick={() => onQuantity(key, line.quantity - 1)}
                  >
                    −
                  </button>
                  <span>{line.quantity}</span>
                  <button
                    type="button"
                    disabled={busy || line.quantity >= 99}
                    aria-label={en ? "Increase quantity" : "زيادة الكمية"}
                    onClick={() => onQuantity(key, line.quantity + 1)}
                  >
                    +
                  </button>
                </div>
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <Link href={editHref} style={{ color: "var(--bb-text-brand)", fontWeight: 700, textDecoration: "underline" }}>
                    {en ? "Edit choices" : "تعديل الاختيارات"}
                  </Link>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove(key)}
                    style={{
                      minHeight: 40,
                      padding: "6px 14px",
                      borderRadius: 20,
                      border: "1px solid var(--bb-border-default)",
                      background: "var(--bb-surface-card)",
                      color: "var(--bb-border-error)",
                      fontWeight: 700,
                      cursor: busy ? "default" : "pointer",
                    }}
                  >
                    {en ? "Remove" : "إزالة"}
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Cart({ locale = "ar", theme = "light" }: Props) {
  const root = appRoot(locale, theme);
  const en = locale === "en";
  const demo = parsePreview(useSearchParams().get("demo"));
  const guestLines = useGuestCart();

  const [mode, setMode] = useState<"loading" | "guest" | "customer">("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [serverCart, setServerCart] = useState<ServerCart | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFailed, setImportFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [retryableMutation, setRetryableMutation] = useState<PendingCartMutation | null>(null);
  const [retryableImportKind, setRetryableImportKind] = useState<"import" | "merge" | "replace" | null>(null);

  const pendingMutationRef = useRef<PendingCartMutation | null>(null);
  const autoImportKeyRef = useRef<string | null>(null);

  const initialize = useCallback(async (showLoading = true) => {
    if (showLoading) setMode("loading");
    setLoadFailed(false);
    setError(null);
    setStaleConflict(false);
    setImportFailed(false);
    setRetryableMutation(null);
    setRetryableImportKind(null);
    try {
      const customer = await detectCustomerSession();
      if (customer) {
        const cart = await loadServerCart();
        setSession(customer);
        setServerCart(cart);
        setMode("customer");
      } else {
        setSession(null);
        setServerCart(null);
        setMode("guest");
      }
    } catch {
      setLoadFailed(true);
      setMode("customer");
      setError(en ? "Could not load your cart. Try again." : "تعذر تحميل سلتك. حاول مرة أخرى.");
    }
  }, [en]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    async function boot() {
      try {
        const customer = await detectCustomerSession();
        if (!active) return;
        if (customer) {
          const cart = await loadServerCart();
          if (!active) return;
          setSession(customer);
          setServerCart(cart);
          setMode("customer");
        } else {
          setSession(null);
          setServerCart(null);
          setMode("guest");
        }
      } catch {
        if (!active) return;
        setLoadFailed(true);
        setMode("customer");
        setError(en ? "Could not load your cart. Try again." : "تعذر تحميل سلتك. حاول مرة أخرى.");
      }
    }
    void boot();
    return () => { active = false; };
  }, [demo, en]);

  const reloadServerCart = useCallback(async () => {
    setBusy(true);
    setError(null);
    setStaleConflict(false);
    setImportFailed(false);
    setRetryableMutation(null);
    setRetryableImportKind(null);
    pendingMutationRef.current = null;
    clearPendingGuestImport();
    autoImportKeyRef.current = null;
    try {
      const cart = await loadServerCart();
      setServerCart(cart);
      setLoadFailed(false);
    } catch {
      setError(en ? "Could not reload your cart. Try again." : "تعذر تحديث سلتك. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }, [en]);

  const getOrCreatePendingImport = useCallback((
    userId: number,
    revision: number,
    kind: "import" | "merge" | "replace",
    lines: CartInput[],
  ): PendingGuestImport => {
    const key = payloadKey(kind, lines);
    const stored = readPendingGuestImport(userId);
    if (stored && stored.kind === kind && stored.revision === revision && stored.key === key) {
      return stored;
    }
    const pending: PendingGuestImport = {
      user_id: userId,
      kind,
      revision,
      mutation_id: createMutationId(),
      lines,
      key,
    };
    writePendingGuestImport(pending);
    return pending;
  }, []);

  const executeReconcile = useCallback(async (
    kind: "import" | "merge" | "replace",
    currentSession: Session,
    currentCart: ServerCart,
    currentGuest: CartLine[],
    explicitPending?: PendingGuestImport | null,
  ) => {
    let lines: CartInput[];
    if (explicitPending && explicitPending.kind === kind && explicitPending.revision === currentCart.revision) {
      lines = explicitPending.lines;
    } else if (kind === "merge") {
      const merged = mergeCartLines(currentCart.lines, currentGuest);
      if (!merged.ok) {
        setError(
          merged.reason === "limit"
            ? (en
              ? "Cannot merge carts because a dish would exceed 99 items."
              : "تعذر دمج السلتين لأن أحد الأصناف سيتجاوز 99.")
            : (en
              ? "One cart can only contain items from one restaurant."
              : "يمكن أن تحتوي السلة على أصناف من مطعم واحد فقط."),
        );
        return;
      }
      lines = merged.lines;
    } else {
      lines = toCartInputs(currentGuest);
    }

    const pending = explicitPending ?? getOrCreatePendingImport(currentSession.id, currentCart.revision, kind, lines);
    setBusy(true);
    setImporting(kind === "import");
    setImportFailed(false);
    setError(null);
    setStaleConflict(false);
    setRetryableMutation(null);
    setRetryableImportKind(null);
    try {
      const saved = await saveServerCart(pending);
      setServerCart(saved);
      clearGuestCart();
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409 && cause.message === "stale_cart") {
        setStaleConflict(true);
        setError(en
          ? "Your cart was updated on another device. Reload your cart before continuing."
          : "تم تحديث سلتك على جهاز آخر. حدّث السلة قبل المتابعة.");
      } else if (cause instanceof RequestError && cause.status === 400) {
        setImportFailed(kind === "import");
        setError(en
          ? "Some items in your guest cart are no longer available or valid. Your guest cart was preserved."
          : "بعض الأصناف في سلة الزائر لم تعد متاحة أو صالحة. تم الاحتفاظ بسلة الزائر.");
      } else {
        setImportFailed(kind === "import");
        setRetryableImportKind(kind);
        setError(en
          ? "Could not save your guest cart. Retry to finish without duplicating items."
          : "تعذر حفظ سلة الزائر. أعد المحاولة لإكمال العملية دون تكرار الأصناف.");
      }
    } finally {
      setBusy(false);
      setImporting(false);
    }
  }, [en, getOrCreatePendingImport]);

  useEffect(() => {
    if (demo || mode !== "customer" || !session || !serverCart) return;
    if (serverCart.lines.length !== 0 || guestLines.length === 0) return;
    const key = `${session.id}:${serverCart.revision}:${payloadKey("import", toCartInputs(guestLines))}`;
    if (autoImportKeyRef.current === key) return;
    autoImportKeyRef.current = key;
    const stored = readPendingGuestImport(session.id);
    const matching = stored && stored.kind === "import" && stored.revision === serverCart.revision
      && stored.key === payloadKey("import", toCartInputs(guestLines))
      ? stored
      : null;
    void executeReconcile("import", session, serverCart, guestLines, matching);
  }, [demo, mode, session, serverCart, guestLines, executeReconcile]);

  async function mutateServerCart(kind: string, nextLines: CartInput[], explicitPending?: PendingCartMutation) {
    if (!serverCart) return;
    const key = payloadKey(kind, nextLines);
    const mutation = explicitPending ?? (() => {
      const existing = pendingMutationRef.current;
      if (existing && existing.revision === serverCart.revision && existing.key === key) {
        return existing;
      }
      const created: PendingCartMutation = {
        revision: serverCart.revision,
        mutation_id: createMutationId(),
        lines: nextLines,
        key,
      };
      pendingMutationRef.current = created;
      return created;
    })();
    setBusy(true);
    setError(null);
    setStaleConflict(false);
    setRetryableMutation(null);
    try {
      const saved = await saveServerCart(mutation);
      pendingMutationRef.current = null;
      setServerCart(saved);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 409 && cause.message === "stale_cart") {
        setStaleConflict(true);
        setError(en
          ? "Your cart was updated on another device. Reload your cart before continuing."
          : "تم تحديث سلتك على جهاز آخر. حدّث السلة قبل المتابعة.");
      } else if (cause instanceof RequestError && cause.status === 400) {
        pendingMutationRef.current = null;
        setError(en
          ? "Your cart update could not be validated. Your previous cart was kept."
          : "تعذر التحقق من تحديث السلة. تم الاحتفاظ بالسلة السابقة.");
      } else {
        setRetryableMutation(mutation);
        setError(en
          ? "Could not update your cart. Retry to apply the change once."
          : "تعذر تحديث سلتك. أعد المحاولة لتطبيق التغيير مرة واحدة.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleQuantity(key: string, nextQuantity: number) {
    if (nextQuantity < 1 || nextQuantity > 99) return;
    if (mode === "customer" && serverCart) {
      const updated = serverCart.lines.map(line => lineKey(line) === key ? { ...line, quantity: nextQuantity } : line);
      await mutateServerCart(`qty:${key}:${nextQuantity}`, toCartInputs(updated));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setGuestLineQuantity(guestLines, key, nextQuantity);
    } catch {
      setError(en ? "Could not update quantity. Try again." : "تعذر تحديث الكمية. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(key: string) {
    if (mode === "customer" && serverCart) {
      const remaining = serverCart.lines.filter(line => lineKey(line) !== key);
      await mutateServerCart(`rm:${key}`, toCartInputs(remaining));
      return;
    }
    setError(null);
    removeGuestLine(guestLines, key);
  }

  if (demo) {
    return <PreviewCart locale={locale} theme={theme} checkoutHref={root + "/checkout?demo=1"} />;
  }

  const shellProps = {
    className: styles.menu,
    "data-theme": theme,
    lang: locale,
    dir: en ? "ltr" : "rtl",
  } as const;

  const nav = (
    <nav className={styles.nav}>
      <Link href={root || "/"}>{en ? "Browse restaurants" : "تصفح المطاعم"}</Link>
    </nav>
  );

  if (mode === "loading") {
    return (
      <main {...shellProps}>
        {nav}
        <p role="status">{en ? "Loading cart…" : "جارٍ تحميل السلة…"}</p>
      </main>
    );
  }

  if (mode === "customer" && loadFailed) {
    return (
      <main {...shellProps}>
        {nav}
        <div role="alert">
          <p>{error ?? (en ? "Could not load your cart. Try again." : "تعذر تحميل سلتك. حاول مرة أخرى.")}</p>
          <button className={styles.retry} type="button" onClick={() => void initialize()}>
            {en ? "Retry" : "إعادة المحاولة"}
          </button>
        </div>
      </main>
    );
  }

  if (mode === "customer" && session && serverCart) {
    const savedLines = serverCart.lines;
    const hasConflict = savedLines.length > 0 && guestLines.length > 0;
    const canMerge = hasConflict && sameRestaurant(savedLines, guestLines);

    if (hasConflict) {
      const savedName = formatRestaurantSlug(savedLines[0].restaurant_slug);
      const guestName = formatRestaurantSlug(guestLines[0].restaurant_slug);
      return (
        <main {...shellProps}>
          {nav}
          <h1>{en ? "Your cart" : "سلتك"}</h1>
          <section
            aria-labelledby="cart-conflict-title"
            style={{
              marginTop: 16,
              padding: 16,
              borderRadius: 16,
              border: "1px solid var(--bb-border-default)",
              background: "var(--bb-surface-card)",
            }}
          >
            <h2 id="cart-conflict-title" style={{ margin: "0 0 8px", fontSize: 20 }}>
              {en ? "Choose how to handle your carts" : "اختر كيفية التعامل مع سلتيك"}
            </h2>
            <p style={{ margin: "0 0 16px" }}>
              {canMerge
                ? (en
                  ? `You have a saved cart and a guest cart from ${savedName}. Merge them, keep your saved cart, or replace it with your guest cart.`
                  : `لديك سلة محفوظة وسلة زائر من ${savedName}. يمكنك دمجهما، أو الاحتفاظ بالسلة المحفوظة، أو استبدالها بسلة الزائر.`)
                : (en
                  ? `One cart can only contain items from one restaurant. Keep your saved cart from ${savedName} or replace it with your guest cart from ${guestName}.`
                  : `يمكن أن تحتوي السلة على أصناف من مطعم واحد فقط. احتفظ بسلتك المحفوظة من ${savedName} أو استبدلها بسلة الزائر من ${guestName}.`)}
            </p>
            <section aria-labelledby="saved-cart-heading" style={{ marginBottom: 16 }}>
              <h3 id="saved-cart-heading" style={{ margin: "0 0 8px" }}>
                {en ? "Saved cart" : "السلة المحفوظة"} ({savedName})
              </h3>
              <CartLinesList lines={savedLines} locale={locale} root={root} editable={false} busy={busy} />
              <div className={styles.row}>
                <strong>{en ? "Saved subtotal" : "مجموع السلة المحفوظة"}</strong>
                <output dir="ltr">{subtotal(savedLines)} {savedLines[0].currency}</output>
              </div>
            </section>
            <section aria-labelledby="guest-cart-heading" style={{ marginBottom: 16 }}>
              <h3 id="guest-cart-heading" style={{ margin: "0 0 8px" }}>
                {en ? "Guest cart" : "سلة الزائر"} ({guestName})
              </h3>
              <CartLinesList lines={guestLines} locale={locale} root={root} editable={false} busy={busy} />
              <div className={styles.row}>
                <strong>{en ? "Guest subtotal" : "مجموع سلة الزائر"}</strong>
                <output dir="ltr">{subtotal(guestLines)} {guestLines[0].currency}</output>
              </div>
            </section>
            {error && (
              <div role="alert" style={{ marginBottom: 12 }}>
                <p>{error}</p>
                {staleConflict && (
                  <button className={styles.retry} type="button" disabled={busy} onClick={() => void reloadServerCart()}>
                    {en ? "Reload cart" : "تحديث السلة"}
                  </button>
                )}
                {retryableImportKind && !staleConflict && (
                  <button
                    className={styles.retry}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const stored = readPendingGuestImport(session.id);
                      const expectedLines = (() => {
                        if (retryableImportKind === "merge") {
                          const merged = mergeCartLines(serverCart.lines, guestLines);
                          return merged.ok ? merged.lines : null;
                        }
                        return toCartInputs(guestLines);
                      })();
                      const matching = stored
                        && expectedLines !== null
                        && stored.kind === retryableImportKind
                        && stored.revision === serverCart.revision
                        && stored.key === payloadKey(retryableImportKind, expectedLines)
                        ? stored
                        : null;
                      void executeReconcile(retryableImportKind, session, serverCart, guestLines, matching);
                    }}
                  >
                    {en ? "Retry" : "إعادة المحاولة"}
                  </button>
                )}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {canMerge && (
                <button
                  type="button"
                  disabled={busy || staleConflict}
                  onClick={() => void executeReconcile("merge", session, serverCart, guestLines)}
                  style={{
                    minHeight: 44,
                    padding: "10px 20px",
                    borderRadius: 24,
                    border: "none",
                    background: "var(--bb-background-inverse)",
                    color: "var(--bb-background-default)",
                    fontWeight: 700,
                    cursor: busy || staleConflict ? "default" : "pointer",
                  }}
                >
                  {en ? "Merge carts" : "دمج السلتين"}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearGuestCart();
                  setError(null);
                  setStaleConflict(false);
                  setImportFailed(false);
                  setRetryableImportKind(null);
                }}
                style={{
                  minHeight: 44,
                  padding: "10px 20px",
                  borderRadius: 24,
                  border: "1px solid var(--bb-border-default)",
                  background: "var(--bb-surface-card)",
                  fontWeight: 700,
                  cursor: busy ? "default" : "pointer",
                }}
              >
                {en ? "Keep saved cart" : "الاحتفاظ بالسلة المحفوظة"}
              </button>
              <button
                type="button"
                disabled={busy || staleConflict}
                onClick={() => void executeReconcile("replace", session, serverCart, guestLines)}
                style={{
                  minHeight: 44,
                  padding: "10px 20px",
                  borderRadius: 24,
                  border: "1px solid var(--bb-border-default)",
                  background: "var(--bb-background-brand)",
                  color: "var(--bb-text-brand)",
                  fontWeight: 700,
                  cursor: busy || staleConflict ? "default" : "pointer",
                }}
              >
                {en ? "Replace with guest cart" : "الاستبدال بسلة الزائر"}
              </button>
            </div>
          </section>
        </main>
      );
    }

    if (importing) {
      return (
        <main {...shellProps}>
          {nav}
          <p role="status">{en ? "Saving your cart…" : "جارٍ حفظ سلتك…"}</p>
        </main>
      );
    }

    const currency = savedLines[0]?.currency ?? "";
    const showCheckout = savedLines.length > 0 && !staleConflict && !busy;

    return (
      <main {...shellProps}>
        {nav}
        {savedLines.length === 0 ? (
          <>
            <h1>{en ? "Your cart is empty" : "سلتك فارغة"}</h1>
            {error && (
              <div role="alert" style={{ marginTop: 12 }}>
                <p>{error}</p>
                {staleConflict && (
                  <button className={styles.retry} type="button" disabled={busy} onClick={() => void reloadServerCart()}>
                    {en ? "Reload cart" : "تحديث السلة"}
                  </button>
                )}
                {(importFailed || retryableImportKind === "import") && guestLines.length > 0 && !staleConflict && (
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      className={styles.retry}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const stored = readPendingGuestImport(session.id);
                        const matching = stored
                          && stored.kind === "import"
                          && stored.revision === serverCart.revision
                          && stored.key === payloadKey("import", toCartInputs(guestLines))
                          ? stored
                          : null;
                        void executeReconcile("import", session, serverCart, guestLines, matching);
                      }}
                    >
                      {en ? "Retry import" : "إعادة استيراد السلة"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        clearGuestCart();
                        setError(null);
                        setImportFailed(false);
                        setRetryableImportKind(null);
                      }}
                      style={{ minHeight: 44, padding: "8px 16px", borderRadius: 20, border: "1px solid var(--bb-border-default)", background: "var(--bb-surface-card)", cursor: "pointer" }}
                    >
                      {en ? "Discard guest cart" : "تجاهل سلة الزائر"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <h1>{en ? "Your cart" : "سلتك"}</h1>
            <CartLinesList
              lines={savedLines}
              locale={locale}
              root={root}
              editable
              busy={busy}
              onQuantity={(key, nextQuantity) => void handleQuantity(key, nextQuantity)}
              onRemove={key => void handleRemove(key)}
            />
            {error && (
              <div role="alert" style={{ marginBottom: 12 }}>
                <p>{error}</p>
                {staleConflict && (
                  <button className={styles.retry} type="button" disabled={busy} onClick={() => void reloadServerCart()}>
                    {en ? "Reload cart" : "تحديث السلة"}
                  </button>
                )}
                {retryableMutation && !staleConflict && (
                  <button
                    className={styles.retry}
                    type="button"
                    disabled={busy}
                    onClick={() => void mutateServerCart(retryableMutation.key, retryableMutation.lines, retryableMutation)}
                  >
                    {en ? "Retry" : "إعادة المحاولة"}
                  </button>
                )}
              </div>
            )}
            <div className={styles.row}>
              <strong>{en ? "Subtotal" : "المجموع الفرعي"}</strong>
              <output dir="ltr">{subtotal(savedLines)} {currency}</output>
            </div>
            {showCheckout ? (
              <Link className={styles.buy} href={`${root}/checkout`}>
                {en ? "Proceed to checkout" : "المتابعة للدفع"}
              </Link>
            ) : (
              <button className={styles.buy} type="button" disabled>
                {en ? "Proceed to checkout" : "المتابعة للدفع"}
              </button>
            )}
          </>
        )}
      </main>
    );
  }

  const currency = guestLines[0]?.currency ?? "";
  return (
    <main {...shellProps}>
      {nav}
      {guestLines.length === 0 ? (
        <h1>{en ? "Your cart is empty" : "سلتك فارغة"}</h1>
      ) : (
        <>
          <h1>{en ? "Your cart" : "سلتك"}</h1>
          <CartLinesList
            lines={guestLines}
            locale={locale}
            root={root}
            editable
            busy={busy}
            onQuantity={(key, nextQuantity) => void handleQuantity(key, nextQuantity)}
            onRemove={key => void handleRemove(key)}
          />
          {error && (
            <div role="alert" style={{ marginBottom: 12 }}>
              <p>{error}</p>
            </div>
          )}
          <div className={styles.row}>
            <strong>{en ? "Subtotal" : "المجموع الفرعي"}</strong>
            <output dir="ltr">{subtotal(guestLines)} {currency}</output>
          </div>
          <Link className={styles.buy} href={`${root}/sign-in?returnTo=${encodeURIComponent("/cart")}`}>
            {en ? "Sign in to checkout" : "سجّل الدخول للدفع"}
          </Link>
        </>
      )}
    </main>
  );
}

export function CartScreen(props: Props) {
  return <Suspense><Cart {...props} /></Suspense>;
}

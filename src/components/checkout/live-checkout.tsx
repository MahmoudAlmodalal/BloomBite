"use client";

import { parsePreview } from "@/lib/qa-preview";
import Link from "next/link";
import { CollectionChoices, type CollectionOptions } from "@/components/account/saved-payment-methods";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, appRoot, RequestError } from "@/components/identity/api";
import { readGuestCart, type CartLine } from "@/lib/live-cart";
import {
  cacheOrderReceipt,
  clearSubmissionKey,
  placeOrder,
  submissionKeyForQuote,
  supportsApplePay,
  type PaymentMethod,
} from "@/lib/live-orders";
import { CheckoutScreen as PreviewCheckout } from "./checkout-screen";
import menu from "../catalog/catalog-menu.module.css";
import styles from "./checkout.module.css";

type CartResponse = {
  revision: number;
  lines: CartLine[];
};

type SavedAddress = {
  id: number;
  name: string;
  is_default: boolean;
  revision: number;
  address: string;
  instructions: string;
  latitude: string | number;
  longitude: string | number;
};

type AddressesResponse = {
  addresses: SavedAddress[];
};

type CouponError = "invalid" | "minimum" | "currency" | "target" | "time" | "usage" | "disabled";

type Quote = {
  quote_id: string;
  expires_at: string;
  revision: number;
  address_id: number;
  address_revision: number;
  restaurant_id: string;
  lines: CartLine[];
  changed: boolean;
  reasons: string[];
  mode: "platform" | "merchant";
  subtotal: string;
  fee: string;
  discount: string;
  coupon_code?: string;
  coupon_error?: CouponError | string;
  total: string;
  minimum_subtotal: string;
  shortfall: string;
  currency: string;
  reviewed: boolean;
  payment_methods: PaymentMethod[];
};

type Props = {
  confirmedHref?: string;
  failedHref?: string;
  locale?: "ar" | "en";
  theme?: "light" | "dark";
};

const moneyPattern = /^\d+\.\d{2}$/;

const reasonMessages: Record<string, { en: string; ar: string }> = {
  price_changed: {
    en: "Prices have changed since your last quote.",
    ar: "تغيّرت الأسعار منذ آخر عرض سعر.",
  },
  stock_changed: {
    en: "One or more items are sold out or unavailable.",
    ar: "أصبح أحد الأصناف أو أكثر غير متوفر.",
  },
  cart_changed: {
    en: "Your cart was updated on another tab or device.",
    ar: "تم تحديث سلتك من جهاز أو تبويب آخر.",
  },
  options_changed: {
    en: "Selected item options have changed.",
    ar: "تغيّرت خيارات الأصناف المحددة.",
  },
  address_changed: {
    en: "Your saved delivery address has changed.",
    ar: "تغيّر عنوان التوصيل المحفوظ.",
  },
  address_inaccessible: {
    en: "The selected address is not accessible for delivery.",
    ar: "لا يمكن الوصول إلى العنوان المحدد للتوصيل.",
  },
  coverage_changed: {
    en: "Delivery coverage changed or this address is outside the delivery area.",
    ar: "تغيّرت تغطية التوصيل أو أن العنوان خارج نطاق التوصيل.",
  },
  fee_changed: {
    en: "The delivery fee has changed.",
    ar: "تغيّرت رسوم التوصيل.",
  },
  mode_changed: {
    en: "The fulfillment mode has changed.",
    ar: "تغيّرت طريقة التوصيل.",
  },
  minimum_changed: {
    en: "The minimum order subtotal has changed.",
    ar: "تغيّر الحد الأدنى للطلب.",
  },
  currency_changed: {
    en: "The order currency has changed.",
    ar: "تغيّرت عملة الطلب.",
  },
  cart_empty: {
    en: "Your cart is now empty.",
    ar: "أصبحت سلتك فارغة.",
  },
  minimum_not_met: {
    en: "Your subtotal is below the minimum order amount.",
    ar: "المجموع الفرعي أقل من الحد الأدنى للطلب.",
  },
  restaurant_unavailable: {
    en: "The restaurant is currently closed or paused.",
    ar: "المطعم مغلق أو متوقف عن استقبال الطلبات حاليًا.",
  },
  expired: {
    en: "This quote has expired. Refresh to get current pricing.",
    ar: "انتهت صلاحية عرض السعر. حدّث العرض للحصول على السعر الحالي.",
  },
  promotion_changed: {
    en: "The promotion terms or coupon eligibility changed. Please review the updated total.",
    ar: "تغيّرت شروط العرض أو أهلية القسيمة. يُرجى مراجعة الإجمالي المحدّث.",
  },
};

const couponErrorMessages: Record<CouponError, { en: string; ar: string }> = {
  invalid: {
    en: "This coupon code is invalid.",
    ar: "رمز القسيمة غير صالح.",
  },
  minimum: {
    en: "Your order does not meet the minimum spend for this coupon.",
    ar: "لا يحقق طلبك الحد الأدنى للإنفاق لهذه القسيمة.",
  },
  currency: {
    en: "This coupon is not valid for your order currency.",
    ar: "هذه القسيمة غير صالحة لعملة طلبك.",
  },
  target: {
    en: "This coupon does not apply to the items or restaurant in your cart.",
    ar: "لا تنطبق هذه القسيمة على الأصناف أو المطعم في سلتك.",
  },
  time: {
    en: "This coupon has expired or is not active right now.",
    ar: "انتهت صلاحية هذه القسيمة أو أنها غير فعالة حاليًا.",
  },
  usage: {
    en: "This coupon has reached its usage limit.",
    ar: "تم الوصول إلى حد استخدام هذه القسيمة.",
  },
  disabled: {
    en: "Promotions are currently disabled.",
    ar: "العروض الترويجية معطّلة حاليًا.",
  },
};

function describeCouponError(code: string, locale: "ar" | "en") {
  return (
    couponErrorMessages[code as CouponError]?.[locale] ??
    (locale === "en" ? "This coupon could not be applied." : "تعذّر تطبيق هذه القسيمة.")
  );
}

function describeReason(reason: string, locale: "ar" | "en") {
  return (
    reasonMessages[reason]?.[locale] ??
    (locale === "en"
      ? "Quote terms changed. Refresh and review again."
      : "تغيّرت تفاصيل عرض السعر. يُرجى التحديث والمراجعة مجددًا.")
  );
}

function asReasons(data?: Record<string, unknown>): string[] {
  return Array.isArray(data?.reasons)
    ? data.reasons.filter((value): value is string => typeof value === "string")
    : [];
}

const paymentLabels: Record<PaymentMethod, { en: string; ar: string }> = {
  cash_on_delivery: { en: "Cash on delivery — pay when delivered", ar: "الدفع نقدًا عند الاستلام" },
  electronic: { en: "Electronic payment (awaiting payment)", ar: "الدفع الإلكتروني (بانتظار الدفع)" },
  apple_pay: { en: "Apple Pay", ar: "Apple Pay" },
};

function asQuote(value: unknown, applePaySupported = false): Quote | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.quote_id !== "string" ||
    !Array.isArray(candidate.lines) ||
    typeof candidate.total !== "string" ||
    typeof candidate.subtotal !== "string" ||
    typeof candidate.fee !== "string" ||
    typeof candidate.discount !== "string" ||
    typeof candidate.currency !== "string" ||
    typeof candidate.expires_at !== "string"
  ) {
    return null;
  }
  const offered = candidate.payment_methods;
  const methods = (Object.keys(paymentLabels) as PaymentMethod[]).filter(method =>
    Array.isArray(offered) && offered.includes(method) &&
    (method !== "apple_pay" || (applePaySupported && candidate.apple_pay_route === "web")),
  );
  return {
    ...(candidate as Quote),
    coupon_code: typeof candidate.coupon_code === "string" ? candidate.coupon_code : undefined,
    coupon_error: typeof candidate.coupon_error === "string" ? candidate.coupon_error : undefined,
    reviewed: candidate.reviewed === true,
    payment_methods: methods,
  };
}

function formatExpiry(value: string, locale: "ar" | "en") {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "en" ? "en" : "ar", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function lineIdentity(line: CartLine) {
  const picks = line.selections.map(s => `${s.group_id}:${s.choice_id}`).sort().join("/");
  return `${line.restaurant_id}/${line.item_id}/${picks}`;
}

function Checkout({ confirmedHref, locale = "ar", theme = "light" }: Props) {
  const router = useRouter();
  const en = locale === "en";
  const dark = theme === "dark";
  const root = appRoot(locale, theme);
  const homeHref = root || "/";
  const cartHref = `${root}/cart`;
  const defaultConfirmedHref = `${root}/order-confirmed`;
  const addressesHref = dark ? `${en ? "/en" : ""}/account/addresses` : `${root}/account/addresses`;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);

  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | undefined>();
  const [collection, setCollection] = useState<CollectionOptions>({});
  const [notes, setNotes] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quoteError, setQuoteError] = useState<{ title: string; reasons: string[] } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const loadSeq = useRef(0);
  const requestSeq = useRef(0);
  const lastQuoteId = useRef<string | undefined>(undefined);
  const appliedCouponRef = useRef("");
  const paymentRadioRef = useRef<HTMLInputElement>(null);
  const wasReviewedRef = useRef(false);

  useEffect(() => {
    const isReviewed = Boolean(quote?.reviewed);
    if (isReviewed && !wasReviewedRef.current) {
      paymentRadioRef.current?.focus();
    }
    wasReviewedRef.current = isReviewed;
  }, [quote?.reviewed, quote?.payment_methods.length]);

  const syncCouponFromQuote = useCallback((next: Quote) => {
    const code = typeof next.coupon_code === "string" ? next.coupon_code.trim() : "";
    appliedCouponRef.current = code;
    setAppliedCoupon(code);
  }, []);

  const redirectToSignIn = useCallback(() => {
    window.location.replace(`${root}/sign-in?returnTo=${encodeURIComponent("/checkout")}`);
  }, [root]);

  const requestQuote = useCallback(
    async (
      currentCart: CartResponse,
      address: SavedAddress,
      previousQuoteId?: string,
      couponCode?: string,
    ) => {
      if (!currentCart.lines.length) {
        setQuote(null);
        setQuoteError(null);
        return;
      }
      const activeCoupon = (couponCode !== undefined ? couponCode : appliedCouponRef.current).trim();
      const seq = ++requestSeq.current;
      setQuoting(true);
      setQuote(null);
      setQuoteError(null);
      try {
        const body: {
          revision: number;
          address_id: number;
          address_revision: number;
          previous_quote_id?: string;
          coupon_code?: string;
        } = {
          revision: currentCart.revision,
          address_id: address.id,
          address_revision: address.revision,
        };
        if (previousQuoteId) body.previous_quote_id = previousQuoteId;
        if (activeCoupon) body.coupon_code = activeCoupon;
        const result = await api<Quote>("account/quote", body);
        if (seq !== requestSeq.current) return;
        const next: Quote = {
          ...result,
          coupon_code: typeof result.coupon_code === "string" ? result.coupon_code : undefined,
          coupon_error: typeof result.coupon_error === "string" ? result.coupon_error : undefined,
          reviewed: false,
          payment_methods: [],
        };
        lastQuoteId.current = next.quote_id;
        syncCouponFromQuote(next);
        setNow(Date.now());
        setQuote(next);
        if (next.changed && next.reasons.length > 0) {
          setQuoteError({
            title: en ? "Your quote has changed" : "تغيّر عرض السعر",
            reasons: next.reasons,
          });
        }
      } catch (failure) {
        if (seq !== requestSeq.current) return;
        if (failure instanceof RequestError) {
          if ([401, 403].includes(failure.status)) {
            redirectToSignIn();
            return;
          }
          const reasons = asReasons(failure.data);
          if (failure.message === "empty_cart") {
            setCart({ revision: currentCart.revision, lines: [] });
            setQuote(null);
            setQuoteError(null);
            return;
          }
          if (failure.message === "unsupported_destination") {
            setQuoteError({
              title: en ? "Outside delivery area" : "خارج نطاق التوصيل",
              reasons: reasons.length ? reasons : ["coverage_changed"],
            });
            return;
          }
          if (failure.message === "cart_unavailable") {
            setQuoteError({
              title: en ? "Some items in your cart are unavailable" : "بعض أصناف سلتك غير متوفرة حاليًا",
              reasons: reasons.length ? reasons : ["stock_changed"],
            });
            return;
          }
          if (failure.message === "address_changed" || failure.message === "address_not_found") {
            setQuoteError({
              title: en ? "Your saved address changed" : "تغيّر عنوانك المحفوظ",
              reasons: ["address_changed"],
            });
            return;
          }
          if (failure.message === "stale_cart") {
            setQuoteError({
              title: en ? "Your cart was updated" : "تم تحديث سلتك",
              reasons: ["cart_changed"],
            });
            return;
          }
          if (failure.message === "currency_mismatch") {
            setQuoteError({
              title: en ? "Currency mismatch" : "تعارض في عملة الطلب",
              reasons: ["currency_changed"],
            });
            return;
          }
        }
        setQuoteError({
          title: en ? "Unable to calculate your quote" : "تعذر احتساب عرض السعر",
          reasons: [],
        });
      } finally {
        if (seq === requestSeq.current) setQuoting(false);
      }
    },
    [en, redirectToSignIn, syncCouponFromQuote],
  );

  const loadCheckout = useCallback(
    async (preferredAddressId?: number | null) => {
      if (readGuestCart().length > 0) {
        window.location.replace(cartHref);
        return;
      }
      const seq = ++loadSeq.current;
      setLoading(true);
      setLoadError(null);
      try {
        const [cartData, addressData] = await Promise.all([
          api<CartResponse>("account/cart"),
          api<AddressesResponse>("account/addresses"),
        ]);
        if (seq !== loadSeq.current) return;
        setCart(cartData);
        const saved = addressData.addresses ?? [];
        setAddresses(saved);
        if (!cartData.lines.length || !saved.length) {
          setSelectedAddressId(null);
          setQuote(null);
          setQuoteError(null);
          return;
        }
        const chosen =
          (preferredAddressId != null ? saved.find(row => row.id === preferredAddressId) : undefined) ??
          saved.find(row => row.is_default) ??
          saved[0];
        setSelectedAddressId(chosen.id);
        await requestQuote(cartData, chosen, lastQuoteId.current);
      } catch (failure) {
        if (seq !== loadSeq.current) return;
        if (failure instanceof RequestError && [401, 403].includes(failure.status)) {
          redirectToSignIn();
          return;
        }
        setLoadError(
          en ? "Unable to load checkout details. Please try again." : "تعذر تحميل تفاصيل الدفع. يُرجى المحاولة مجددًا.",
        );
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [cartHref, en, redirectToSignIn, requestQuote],
  );

  useEffect(() => {
    if (readGuestCart().length > 0) {
      window.location.replace(cartHref);
      return;
    }
    const seqRef = loadSeq;
    const seq = ++seqRef.current;
    async function init() {
      try {
        const [cartData, addressData] = await Promise.all([
          api<CartResponse>("account/cart"),
          api<AddressesResponse>("account/addresses"),
        ]);
        if (seq !== seqRef.current) return;
        setCart(cartData);
        const saved = addressData.addresses ?? [];
        setAddresses(saved);
        if (!cartData.lines.length || !saved.length) {
          setSelectedAddressId(null);
          setQuote(null);
          setQuoteError(null);
          return;
        }
        const chosen = saved.find(row => row.is_default) ?? saved[0];
        setSelectedAddressId(chosen.id);
        await requestQuote(cartData, chosen, lastQuoteId.current);
      } catch (failure) {
        if (seq !== seqRef.current) return;
        if (failure instanceof RequestError && [401, 403].includes(failure.status)) {
          redirectToSignIn();
          return;
        }
        setLoadError(
          en ? "Unable to load checkout details. Please try again." : "تعذر تحميل تفاصيل الدفع. يُرجى المحاولة مجددًا.",
        );
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    }
    void init();
    return () => {
      seqRef.current += 1;
    };
  }, [cartHref, en, redirectToSignIn, requestQuote]);

  useEffect(() => {
    if (!quote) return;
    const ms = Date.parse(quote.expires_at) - Date.now();
    if (Number.isNaN(ms)) return;
    const delay = ms <= 0 ? 0 : Math.min(ms + 50, 2_147_483_647);
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [quote]);

  const selectedAddress = addresses.find(row => row.id === selectedAddressId) ?? null;

  function handleAddressChange(addressId: number) {
    setSelectedAddressId(addressId);
    const nextAddress = addresses.find(row => row.id === addressId);
    if (cart && nextAddress) {
      void requestQuote(cart, nextAddress, lastQuoteId.current);
    }
  }

  async function handleRefreshQuote() {
    if (!cart || !selectedAddress) {
      await loadCheckout(selectedAddressId);
      return;
    }
    await loadCheckout(selectedAddress.id);
  }

  function handleApplyCoupon(event: FormEvent) {
    event.preventDefault();
    if (!cart || !selectedAddress || quoting || reviewing || placing) return;
    const code = couponInput.trim();
    appliedCouponRef.current = code;
    setAppliedCoupon(code);
    void requestQuote(cart, selectedAddress, lastQuoteId.current, code);
  }

  function handleRemoveCoupon() {
    if (!cart || !selectedAddress || quoting || reviewing || placing) return;
    appliedCouponRef.current = "";
    setAppliedCoupon("");
    setCouponInput("");
    void requestQuote(cart, selectedAddress, lastQuoteId.current, "");
  }

  async function handleReviewQuote() {
    if (!quote || reviewing || quoting) return;
    const seq = ++requestSeq.current;
    setReviewing(true);
    setQuoteError(null);
    try {
      const applePaySupported = supportsApplePay();
      const reviewed = asQuote(await api<unknown>("account/quote/review", {
        quote_id: quote.quote_id,
        ...(applePaySupported && { apple_pay_route: "web" }),
      }), applePaySupported);
      if (seq !== requestSeq.current) return;
      if (!reviewed?.reviewed) {
        setQuoteError({
          title: en ? "Unable to review quote. Please try again." : "تعذر مراجعة عرض السعر. يُرجى المحاولة مجددًا.",
          reasons: [],
        });
        return;
      }
      setNow(Date.now());
      lastQuoteId.current = reviewed.quote_id;
      setPaymentMethod(reviewed.payment_methods[0]);
      setCollection({});
      setQuote(reviewed);
    } catch (failure) {
      if (seq !== requestSeq.current) return;
      if (failure instanceof RequestError) {
        if ([401, 403].includes(failure.status)) {
          redirectToSignIn();
          return;
        }
        const reasons = asReasons(failure.data);
        if (failure.message === "quote_expired") {
          setQuote(null);
          setQuoteError({
            title: en ? "Quote expired" : "انتهت صلاحية عرض السعر",
            reasons: reasons.length ? reasons : ["expired"],
          });
          return;
        }
        if (failure.message === "minimum_not_met") {
          setQuoteError({
            title: en ? "Minimum order not met" : "لم يكتمل الحد الأدنى للطلب",
            reasons: reasons.length ? reasons : ["minimum_not_met"],
          });
          return;
        }
        if (failure.message === "quote_stale") {
          const replacement = asQuote(failure.data?.replacement);
          if (replacement) {
            lastQuoteId.current = replacement.quote_id;
            syncCouponFromQuote(replacement);
            setPaymentMethod(undefined);
            setNow(Date.now());
            setQuote({ ...replacement, reviewed: false });
            setQuoteError({
              title: en ? "Your quote changed — review the updated total" : "تغيّر عرض السعر — راجع الإجمالي المحدّث",
              reasons: reasons.length ? reasons : ["price_changed"],
            });
          } else {
            setQuote(null);
            setQuoteError({
              title: en ? "Quote is no longer available" : "لم يعد عرض السعر متاحًا",
              reasons: reasons.length ? reasons : ["stock_changed"],
            });
          }
          return;
        }
      }
      setQuoteError({
        title: en ? "Unable to review quote. Please try again." : "تعذر مراجعة عرض السعر. يُرجى المحاولة مجددًا.",
        reasons: [],
      });
    } finally {
      if (seq === requestSeq.current) setReviewing(false);
    }
  }

  async function handlePlaceOrder() {
    if (!quote || !paymentMethod || !canPlaceOrder) return;
    const trimmedNotes = notes.slice(0, 500);
    const submissionKey = submissionKeyForQuote(quote.quote_id);
    setPlacing(true);
    setQuoteError(null);
    try {
      const order = await placeOrder({
        quote_id: quote.quote_id,
        payment_method: paymentMethod,
        ...(paymentMethod === "electronic" && collection),
        submission_key: submissionKey,
        notes: trimmedNotes,
      });
      cacheOrderReceipt(order);
      clearSubmissionKey(quote.quote_id);
      const target = confirmedHref ?? defaultConfirmedHref;
      router.push(`${target}?order=${encodeURIComponent(order.id)}`);
    } catch (failure) {
      if (failure instanceof RequestError) {
        if ([401, 403].includes(failure.status)) {
          redirectToSignIn();
          return;
        }
        const reasons = asReasons(failure.data);
        if (failure.message === "quote_expired") {
          setQuote(null);
          setQuoteError({
            title: en ? "Quote expired" : "انتهت صلاحية عرض السعر",
            reasons: reasons.length ? reasons : ["expired"],
          });
          return;
        }
        if (failure.message === "quote_stale") {
          const replacement = asQuote(failure.data?.replacement);
          if (replacement) {
            lastQuoteId.current = replacement.quote_id;
            syncCouponFromQuote(replacement);
            setPaymentMethod(undefined);
            setNow(Date.now());
            setQuote({ ...replacement, reviewed: false });
            setQuoteError({
              title: en ? "Your quote changed — review the updated total" : "تغيّر عرض السعر — راجع الإجمالي المحدّث",
              reasons: reasons.length ? reasons : ["price_changed"],
            });
          } else {
            setQuote(current => (current ? { ...current, reviewed: false } : null));
            setQuoteError({
              title: en ? "Order could not be placed — terms changed" : "تعذّر إرسال الطلب — تغيّرت التفاصيل",
              reasons: reasons.length ? reasons : ["price_changed"],
            });
          }
          return;
        }
        if (failure.message === "minimum_not_met") {
          setQuoteError({
            title: en ? "Minimum order not met" : "لم يكتمل الحد الأدنى للطلب",
            reasons: reasons.length ? reasons : ["minimum_not_met"],
          });
          return;
        }
        if (failure.message === "cash_unavailable" || failure.message === "payment_unavailable") {
          setQuote({ ...quote, reviewed: false });
          setQuoteError({
            title: failure.message === "cash_unavailable"
              ? en ? "Cash on delivery is unavailable" : "الدفع عند الاستلام غير متاح"
              : en ? "Payment method unavailable. Review your quote again." : "طريقة الدفع غير متاحة. راجع عرض السعر مجددًا.",
            reasons: [],
          });
          return;
        }
        if (failure.message === "idempotency_conflict") {
          clearSubmissionKey(quote.quote_id);
          setQuoteError({
            title: en ? "Submission conflict" : "تعارض في محاولة إرسال الطلب",
            reasons: [],
          });
          return;
        }
        if (failure.message === "quote_consumed") {
          setQuote(null);
          setQuoteError({
            title: en ? "This quote was already used for an order" : "تم استخدام عرض السعر هذا لطلب سابق",
            reasons: [],
          });
          return;
        }
        if (failure.message === "retry" || failure.status >= 500) {
          // Keep the exact same submission_key so retrying replays safely.
          setQuoteError({
            title: en ? "Temporary error — tap Place order to retry safely" : "خطأ مؤقت — اضغط إرسال الطلب لإعادة المحاولة بأمان",
            reasons: [],
          });
          return;
        }
        setQuoteError({
          title: en ? "Unable to place order. Your cart is unchanged." : "تعذّر إرسال الطلب. سلتك لم تتغيّر.",
          reasons,
        });
        return;
      }
      // Network error or timeout: keep the exact same submission_key.
      setQuoteError({
        title: en ? "Connection issue — tap Place order to retry safely" : "مشكلة في الاتصال — اضغط إرسال الطلب لإعادة المحاولة بأمان",
        reasons: [],
      });
    } finally {
      setPlacing(false);
    }
  }

  const hasShortfall = quote != null && moneyPattern.test(quote.shortfall) && !/^0+\.00$/.test(quote.shortfall);
  const expired = quote != null && !Number.isNaN(Date.parse(quote.expires_at)) && Date.parse(quote.expires_at) <= now;
  const canReview = Boolean(quote && !quoting && !reviewing && !placing && !hasShortfall && !expired && !quote.reviewed);
  const canPlaceOrder = Boolean(
    quote?.reviewed && paymentMethod && quote.payment_methods.includes(paymentMethod) &&
    !expired && !hasShortfall && !quoting && !reviewing && !placing,
  );

  return (
    <main className={menu.menu} data-theme={theme} lang={locale} dir={en ? "ltr" : "rtl"}>
      <nav className={menu.nav}>
        <Link href={cartHref}>{en ? "Back to cart" : "العودة إلى السلة"}</Link>
        <Link href={homeHref}>{en ? "Browse restaurants" : "تصفح المطاعم"}</Link>
      </nav>

      <h1>{en ? "Checkout" : "إتمام الطلب"}</h1>

      {loading ? (
        <p role="status">{en ? "Loading checkout…" : "جارٍ تحميل صفحة الدفع…"}</p>
      ) : loadError ? (
        <section className={styles.empty} role="alert">
          <p>{loadError}</p>
          <button type="button" className={menu.buy} onClick={() => void loadCheckout(selectedAddressId)}>
            {en ? "Retry" : "حاول مجددًا"}
          </button>
        </section>
      ) : !cart || cart.lines.length === 0 ? (
        <section className={styles.empty} aria-labelledby="empty-checkout-title">
          <h2 id="empty-checkout-title">{en ? "Your cart is empty" : "سلتك فارغة"}</h2>
          <p>{en ? "Add something to your cart before checking out." : "أضف وجبة إلى سلتك قبل متابعة الدفع."}</p>
          <Link className={menu.buy} href={homeHref}>
            {en ? "Browse restaurants" : "تصفح المطاعم"}
          </Link>
        </section>
      ) : addresses.length === 0 ? (
        <section className={styles.empty} aria-labelledby="no-address-title">
          <h2 id="no-address-title">{en ? "No saved delivery addresses" : "لا توجد عناوين توصيل محفوظة"}</h2>
          <p>{en ? "Add a delivery address to get a quote for your cart." : "أضف عنوان توصيل للحصول على عرض سعر لسلتك."}</p>
          <Link className={menu.buy} href={addressesHref}>
            {en ? "Add delivery address" : "إضافة عنوان توصيل"}
          </Link>
        </section>
      ) : (
        <div className={menu.product}>
          <div>
            <section className={styles.address} aria-labelledby="delivery-address-heading">
              <h2 id="delivery-address-heading">{en ? "Delivery address" : "عنوان التوصيل"}</h2>
              <label className={styles.choice}>
                {en ? "Deliver to" : "التوصيل إلى"}
                <select
                  value={selectedAddressId ?? ""}
                  disabled={reviewing || placing}
                  onChange={event => handleAddressChange(Number(event.target.value))}
                >
                  {addresses.map(row => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              {selectedAddress && (
                <div>
                  <p>{selectedAddress.address}</p>
                  {selectedAddress.instructions && <small>{selectedAddress.instructions}</small>}
                </div>
              )}
              <Link href={addressesHref}>{en ? "Manage addresses" : "إدارة العناوين"}</Link>
            </section>

            {quoteError && (
              <aside className={menu.notice} role="alert" aria-live="assertive">
                <strong>{quoteError.title}</strong>
                {quoteError.reasons.length > 0 && (
                  <ul>
                    {quoteError.reasons.map((reason, idx) => (
                      <li key={`${reason}-${idx}`}>{describeReason(reason, locale)}</li>
                    ))}
                  </ul>
                )}
              </aside>
            )}

            {expired && !quoteError && (
              <aside className={menu.notice} role="alert">
                <strong>{en ? "Quote expired" : "انتهت صلاحية عرض السعر"}</strong>
                <p>{describeReason("expired", locale)}</p>
              </aside>
            )}

            {quoting && (
              <p role="status">{en ? "Calculating quote…" : "جارٍ احتساب عرض السعر…"}</p>
            )}

            {quote && (
              <section aria-labelledby="quote-items-heading">
                <h2 id="quote-items-heading">{en ? "Order items" : "الأصناف"}</h2>
                <div>
                  {quote.lines.map(line => (
                    <article key={lineIdentity(line)} className={menu.row}>
                      <div>
                        <h3>
                          {line.quantity} × {line.name[locale]}
                        </h3>
                        {line.choice_names.length > 0 && (
                          <p>{line.choice_names.map(name => name[locale]).join(" · ")}</p>
                        )}
                      </div>
                      <bdi dir="ltr">
                        {line.amount} {line.currency}
                      </bdi>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>

          <section className={styles.address} aria-labelledby="quote-summary-heading" aria-live="polite">
            <h2 id="quote-summary-heading">{en ? "Quote summary" : "ملخص عرض السعر"}</h2>

            <form className={styles.coupon} onSubmit={handleApplyCoupon}>
              <label className={styles.choice} htmlFor="checkout-coupon-code">
                {en ? "Coupon code" : "رمز القسيمة"}
              </label>
              <div className={styles.couponRow}>
                <input
                  id="checkout-coupon-code"
                  type="text"
                  dir="ltr"
                  autoComplete="off"
                  value={couponInput}
                  disabled={quoting || reviewing || placing}
                  onChange={event => setCouponInput(event.target.value)}
                  placeholder={en ? "Enter coupon code" : "أدخل رمز القسيمة"}
                />
                <button type="submit" disabled={quoting || reviewing || placing}>
                  {en ? "Apply" : "تطبيق"}
                </button>
                {(appliedCoupon || quote?.coupon_code) && (
                  <button
                    type="button"
                    disabled={quoting || reviewing || placing}
                    onClick={handleRemoveCoupon}
                  >
                    {en ? "Remove" : "إزالة"}
                  </button>
                )}
              </div>
              {quote?.coupon_error ? (
                <p className={styles.couponError} role="alert">
                  {describeCouponError(quote.coupon_error, locale)}
                </p>
              ) : quote?.coupon_code ? (
                <p className={styles.couponApplied} role="status">
                  {en ? (
                    <>
                      Coupon <bdi dir="ltr">{quote.coupon_code}</bdi> applied
                    </>
                  ) : (
                    <>
                      تم تطبيق القسيمة <bdi dir="ltr">{quote.coupon_code}</bdi>
                    </>
                  )}
                </p>
              ) : null}
            </form>

            {quote ? (
              <>
                <p>
                  <strong>{en ? "Fulfillment" : "طريقة التوصيل"}: </strong>
                  {quote.mode === "platform"
                    ? en ? "Platform delivery" : "التوصيل عبر المنصة"
                    : en ? "Merchant delivery" : "التوصيل عبر المطعم"}
                </p>

                <div className={menu.row}>
                  <span>{en ? "Subtotal" : "المجموع الفرعي"}</span>
                  <output dir="ltr">
                    {quote.subtotal} {quote.currency}
                  </output>
                </div>
                <div className={menu.row}>
                  <span>{en ? "Delivery fee" : "رسوم التوصيل"}</span>
                  <output dir="ltr">
                    {quote.fee} {quote.currency}
                  </output>
                </div>
                <div className={menu.row}>
                  <span>
                    {en ? "Discount" : "الخصم"}
                    {quote.coupon_code && !quote.coupon_error && (
                      <> (<bdi dir="ltr">{quote.coupon_code}</bdi>)</>
                    )}
                  </span>
                  <output dir="ltr">
                    {quote.discount} {quote.currency}
                  </output>
                </div>
                <div className={menu.row}>
                  <strong>{en ? "Total" : "الإجمالي"}</strong>
                  <output dir="ltr">
                    {quote.total} {quote.currency}
                  </output>
                </div>

                <p>
                  {en ? "Expires " : "ينتهي "}
                  <time dateTime={quote.expires_at}>{formatExpiry(quote.expires_at, locale)}</time>
                </p>

                {hasShortfall && (
                  <aside className={menu.notice} role="alert">
                    <strong>{en ? "Minimum order not met" : "لم يكتمل الحد الأدنى للطلب"}</strong>
                    <p>
                      {en ? (
                        <>
                          Minimum subtotal is <bdi dir="ltr">{quote.minimum_subtotal} {quote.currency}</bdi>. Add{" "}
                          <bdi dir="ltr">{quote.shortfall} {quote.currency}</bdi> more to continue.
                        </>
                      ) : (
                        <>
                          الحد الأدنى للمجموع الفرعي هو{" "}
                          <bdi dir="ltr">{quote.minimum_subtotal} {quote.currency}</bdi>. أضف{" "}
                          <bdi dir="ltr">{quote.shortfall} {quote.currency}</bdi> للمتابعة.
                        </>
                      )}
                    </p>
                  </aside>
                )}

                {quote.reviewed && !expired ? (
                  <>
                    <div className={styles.demo} role="status">
                      <div>
                        <strong>{en ? "Quote reviewed" : "تمت مراجعة السعر"}</strong>
                        <span>
                          {quote.payment_methods.length === 0
                            ? en ? "No payment methods available. Refresh your quote to try again." : "لا توجد طرق دفع متاحة. حدّث عرض السعر للمحاولة مجددًا."
                            : en ? "Confirm your payment method and place your order." : "اختر طريقة الدفع ثم أرسل طلبك."}
                        </span>
                      </div>
                    </div>

                    {quote.payment_methods.length > 0 && (
                      <fieldset disabled={placing} className={styles.address}>
                        <legend>{en ? "Payment method" : "طريقة الدفع"}</legend>
                        {quote.payment_methods.map((method, index) => (
                          <label key={method} className={styles.choice}>
                            <input
                              ref={paymentMethod === method || (!paymentMethod && index === 0) ? paymentRadioRef : undefined}
                              type="radio"
                              name="payment_method"
                              value={method}
                              checked={paymentMethod === method}
                              onChange={() => { setPaymentMethod(method); setCollection({}); }}
                            />
                            <span>{paymentLabels[method][locale]}</span>
                          </label>
                        ))}
                        {paymentMethod === "electronic" &&
                          <CollectionChoices en={en} value={collection} onChange={setCollection} />}
                      </fieldset>
                    )}

                    <label className={styles.choice}>
                      <span>{en ? "Order / kitchen notes (optional)" : "ملاحظات للمطعم أو الطلب (اختياري)"}</span>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={notes}
                        disabled={placing}
                        onChange={event => setNotes(event.target.value)}
                        placeholder={en ? "Allergies, extra napkins, gate code…" : "حساسية طعام، أدوات إضافية، تعليمات…"}
                      />
                    </label>

                    <button
                      type="button"
                      className={menu.buy}
                      disabled={!canPlaceOrder}
                      onClick={() => void handlePlaceOrder()}
                    >
                      {placing
                        ? en ? "Placing order…" : "جارٍ إرسال الطلب…"
                        : en ? "Place order" : "إرسال الطلب"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={menu.buy}
                    disabled={!canReview}
                    onClick={() => void handleReviewQuote()}
                  >
                    {reviewing
                      ? en ? "Reviewing…" : "جارٍ المراجعة…"
                      : en ? "Review quote" : "مراجعة عرض السعر"}
                  </button>
                )}
              </>
            ) : (
              !quoting && (
                <p>
                  {en
                    ? "Quote unavailable. Refresh to try again or return to your cart."
                    : "عرض السعر غير متاح حاليًا. حدّث المحاولة أو عُد إلى سلتك."}
                </p>
              )
            )}

            <button
              type="button"
              className={menu.retry}
              disabled={quoting || reviewing || placing}
              onClick={() => void handleRefreshQuote()}
            >
              {en ? "Refresh quote" : "تحديث عرض السعر"}
            </button>
          </section>
        </div>
      )}
    </main>
  );
}

export function LiveCheckout(props: Props) {
  return (
    <Suspense>
      <LiveCheckoutGate {...props} />
    </Suspense>
  );
}

function LiveCheckoutGate(props: Props) {
  if (parsePreview(useSearchParams().get("demo"))) {
    return <PreviewCheckout {...props} />;
  }
  return <Checkout {...props} />;
}

"use client";

import { api, serverCartResetEvent } from "@/components/identity/api";
import type { CartLine } from "./live-cart";

export type PaymentMethod = "cash_on_delivery" | "electronic" | "apple_pay";

export function supportsApplePay() {
  try {
    const { ApplePaySession } = window as Window & {
      ApplePaySession?: { canMakePayments(): boolean };
    };
    return window.isSecureContext && ApplePaySession?.canMakePayments() === true;
  } catch {
    return false;
  }
}

export type OrderStatus =
  | "awaiting_payment"
  | "awaiting_acceptance"
  | "accepted"
  | "preparing"
  | "ready"
  | "delivery_review"
  | "out_for_delivery"
  | "failed"
  | "delivered"
  | "rejected"
  | "cancelled"
  | "expired";

export type DeliveryStatus =
  | "pending"
  | "assigned"
  | "picked_up"
  | "failed"
  | "delivered"
  | "cancelled";

export type PaymentStatus =
  | "uncollected"
  | "cash_due"
  | "pending_payment"
  | "failed"
  | "partially_refunded"
  | "voided"
  | "paid"
  | "refunded";

export type OrderLine = CartLine;

export type OrderDestination = {
  address_id: number;
  name: string;
  address: string;
  instructions: string;
  latitude: string;
  longitude: string;
};

export type OrderEvent = {
  id: number;
  event_type: string;
  from_status: string;
  to_status: string;
  actor_id: number | null;
  actor_role: string;
  reason: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type LiveOrder = {
  id: string;
  reference: string;
  customer_id: number;
  restaurant_id: string;
  restaurant_name: { en: string; ar: string };
  restaurant_slug: string;
  payment_method: PaymentMethod;
  order_status: OrderStatus;
  delivery_status: DeliveryStatus;
  driver_location?: { latitude: number; longitude: number; recorded_at: string };
  delivery_code?: string;
  approved_cash?: string;
  payment_status: PaymentStatus;
  payment_url?: string | null;
  payment_methods?: PaymentMethod[];
  returns?: {
    kind: "cash" | "electronic";
    status: "pending" | "partial" | "completed" | "failed";
    amount: string;
    currency: string;
    created_at: string;
  }[];
  notes: string;
  lines: OrderLine[];
  destination: OrderDestination;
  fulfillment_mode: "platform" | "merchant";
  subtotal: string;
  fee: string;
  discount: string;
  promotion_code?: string | null;
  total: string;
  minimum_subtotal: string;
  currency: string;
  prep_time_minutes: number | null;
  decline_reason: string;
  cancellation_reason: string;
  cancellation_requested_at: string | null;
  cancellation_request_reason: string;
  acceptance_deadline_at: string | null;
  created_at: string;
  updated_at: string;
  timeline?: OrderEvent[];
  replayed?: boolean;
};

export type PlaceOrderPayload = {
  quote_id: string;
  payment_method: PaymentMethod;
  submission_key: string;
  notes: string;
};

const keyPrefix = "bloombite-order-key:";
const receiptPrefix = "bloombite-order-receipt:";

const memoryKeys = new Map<string, string>();
const memoryReceipts = new Map<string, LiveOrder>();

if (typeof window !== "undefined") {
  window.addEventListener(serverCartResetEvent, () => {
    memoryKeys.clear();
    memoryReceipts.clear();
  });
}

function randomKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ord_${crypto.randomUUID()}`;
  }
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function submissionKeyForQuote(quoteId: string): string {
  const cached = memoryKeys.get(quoteId);
  if (cached) return cached;
  try {
    const stored = sessionStorage.getItem(keyPrefix + quoteId);
    if (stored && /^[a-zA-Z0-9_.:-]{1,128}$/.test(stored)) {
      memoryKeys.set(quoteId, stored);
      return stored;
    }
  } catch { /* Storage disabled. */ }
  const generated = randomKey();
  memoryKeys.set(quoteId, generated);
  try {
    sessionStorage.setItem(keyPrefix + quoteId, generated);
  } catch { /* Storage disabled. */ }
  return generated;
}

export function clearSubmissionKey(quoteId: string): void {
  memoryKeys.delete(quoteId);
  try {
    sessionStorage.removeItem(keyPrefix + quoteId);
  } catch { /* Storage disabled. */ }
}

export function cacheOrderReceipt(order: LiveOrder): void {
  // Only a current server response should offer a hosted session or replacement.
  const receipt = { ...order, payment_url: undefined, payment_methods: undefined };
  memoryReceipts.set(order.id, receipt);
  try {
    sessionStorage.setItem(receiptPrefix + order.id, JSON.stringify(receipt));
  } catch { /* Storage disabled. */ }
}

export function readCachedOrderReceipt(orderId: string): LiveOrder | null {
  const cached = memoryReceipts.get(orderId);
  if (cached) return cached;
  try {
    const raw = sessionStorage.getItem(receiptPrefix + orderId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveOrder;
    if (parsed && typeof parsed.id === "string" && typeof parsed.reference === "string") {
      memoryReceipts.set(orderId, parsed);
      return parsed;
    }
  } catch { /* Storage disabled or invalid JSON. */ }
  return null;
}

export type OrderScope = "all" | "current" | "past";

export type OrdersListResponse = {
  orders: LiveOrder[];
  scope: OrderScope;
};

export async function placeOrder(payload: PlaceOrderPayload): Promise<LiveOrder> {
  return api<LiveOrder>("account/orders", payload);
}

export async function fetchOrders(scope: OrderScope = "all"): Promise<LiveOrder[]> {
  const result = await api<OrdersListResponse>(
    `account/orders?scope=${encodeURIComponent(scope)}`,
  );
  return result.orders;
}

export async function fetchOrder(orderId: string): Promise<LiveOrder> {
  return api<LiveOrder>(`account/orders/${encodeURIComponent(orderId)}`);
}

const orderStatusLabels: Record<OrderStatus, { en: string; ar: string }> = {
  awaiting_payment: { en: "Awaiting payment", ar: "بانتظار الدفع" },
  awaiting_acceptance: { en: "Awaiting restaurant acceptance", ar: "بانتظار قبول المطعم" },
  accepted: { en: "Accepted", ar: "تم القبول" },
  preparing: { en: "Preparing", ar: "قيد التحضير" },
  ready: { en: "Ready for pickup", ar: "جاهز للاستلام" },
  delivery_review: { en: "Delivery under review", ar: "التوصيل قيد المراجعة" },
  out_for_delivery: { en: "Out for delivery", ar: "في طريقه إليك" },
  failed: { en: "Delivery failed", ar: "تعذر التوصيل" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  rejected: { en: "Declined by restaurant", ar: "مرفوض من المطعم" },
  cancelled: { en: "Cancelled", ar: "ملغي" },
  expired: { en: "Expired", ar: "منتهي الصلاحية" },
};

const deliveryStatusLabels: Record<DeliveryStatus, { en: string; ar: string }> = {
  pending: { en: "Delivery pending", ar: "التوصيل قيد الانتظار" },
  assigned: { en: "Driver assigned", ar: "تم تعيين سائق" },
  picked_up: { en: "Picked up", ar: "تم الاستلام" },
  failed: { en: "Delivery failed", ar: "تعذر التوصيل" },
  delivered: { en: "Delivered", ar: "تم التسليم" },
  cancelled: { en: "Cancelled", ar: "ملغي" },
};

const paymentStatusLabels: Record<PaymentStatus, { en: string; ar: string }> = {
  uncollected: { en: "Cash not collected", ar: "لم يُحصّل المبلغ" },
  cash_due: { en: "Cash due on delivery", ar: "نقدًا عند الاستلام" },
  pending_payment: { en: "Payment pending", ar: "بانتظار إتمام الدفع" },
  failed: { en: "Payment failed", ar: "تعذّر الدفع" },
  paid: { en: "Paid", ar: "مدفوع" },
  partially_refunded: { en: "Partially refunded", ar: "مسترد جزئيًا" },
  voided: { en: "Payment voided", ar: "أُلغي الدفع" },
  refunded: { en: "Refunded", ar: "مسترد" },
};

export function orderStatusLabel(status: OrderStatus, locale: "ar" | "en"): string {
  return orderStatusLabels[status]?.[locale] ?? status;
}

export function deliveryStatusLabel(status: DeliveryStatus, locale: "ar" | "en"): string {
  return deliveryStatusLabels[status]?.[locale] ?? status;
}

export function paymentStatusLabel(status: PaymentStatus, locale: "ar" | "en"): string {
  return paymentStatusLabels[status]?.[locale] ?? status;
}

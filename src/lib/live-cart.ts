"use client";

import { useSyncExternalStore } from "react";
import type { Product } from "./catalog";
import { api, RequestError, serverCartResetEvent, type Session } from "@/components/identity/api";

export type CartSelection = { group_id: string; choice_id: string };

export type CartLine = {
  restaurant_id: string;
  restaurant_slug: string;
  item_id: string;
  name: Product["name"];
  quantity: number;
  selections: CartSelection[];
  choice_names: Product["name"][];
  amount: string;
  currency: string;
};

export type CartInput = {
  restaurant_id: string;
  item_id: string;
  quantity: number;
  selections: CartSelection[];
};

export type ServerCart = {
  revision: number;
  lines: CartLine[];
};

export type PendingCartMutation = {
  revision: number;
  mutation_id: string;
  lines: CartInput[];
  key: string;
};

export type PendingGuestImport = PendingCartMutation & {
  user_id: number;
  kind: "import" | "merge" | "replace";
};

const storageKey = "bloombite-guest-cart";
const importIdKey = "bloombite-guest-import-id";
const serverCartEvent = "bloombite-server-cart";

let cachedServerCartCount: number | null = null;

function subscribe(refresh: () => void) {
  window.addEventListener(storageKey, refresh);
  return () => window.removeEventListener(storageKey, refresh);
}

function snapshot() {
  try { return sessionStorage.getItem(storageKey); } catch { return null; }
}

function subscribeServerCount(refresh: () => void) {
  window.addEventListener(serverCartEvent, refresh);
  return () => window.removeEventListener(serverCartEvent, refresh);
}

const amountPattern = /^\d+\.\d{2}$/;
const resetListenerKey = "__bloombite_server_cart_reset_bound__";

if (typeof window !== "undefined" && !(window as unknown as Record<string, boolean>)[resetListenerKey]) {
  (window as unknown as Record<string, boolean>)[resetListenerKey] = true;
  window.addEventListener(serverCartResetEvent, () => {
    publishServerCart(null);
  });
}

function isLocalizedName(value: unknown): value is Product["name"] {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.en === "string" && typeof candidate.ar === "string";
}

function isValidCartLine(value: unknown): value is CartLine {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.restaurant_id === "string"
    && candidate.restaurant_id.length > 0
    && typeof candidate.restaurant_slug === "string"
    && typeof candidate.item_id === "string"
    && candidate.item_id.length > 0
    && isLocalizedName(candidate.name)
    && typeof candidate.quantity === "number"
    && Number.isInteger(candidate.quantity)
    && candidate.quantity >= 1
    && candidate.quantity <= 99
    && Array.isArray(candidate.selections)
    && candidate.selections.every(
      sel => Boolean(sel) && typeof sel === "object"
        && typeof (sel as Record<string, unknown>).group_id === "string"
        && typeof (sel as Record<string, unknown>).choice_id === "string",
    )
    && Array.isArray(candidate.choice_names)
    && candidate.choice_names.every(isLocalizedName)
    && typeof candidate.amount === "string"
    && amountPattern.test(candidate.amount)
    && typeof candidate.currency === "string"
    && candidate.currency.length > 0
  );
}

function parseGuestCart(value: string | null): CartLine[] {
  try {
    const lines = value && JSON.parse(value);
    return Array.isArray(lines) ? lines.filter(isValidCartLine) : [];
  } catch {
    return [];
  }
}

export function readGuestCart(): CartLine[] {
  return parseGuestCart(snapshot());
}

export function useGuestCart(): CartLine[] {
  const value = useSyncExternalStore(subscribe, snapshot, () => null);
  return parseGuestCart(value);
}

export function useServerCartCount(): number | null {
  return useSyncExternalStore(subscribeServerCount, () => cachedServerCartCount, () => null);
}

export function publishServerCart(cart: ServerCart | null) {
  cachedServerCartCount = cart ? cart.lines.reduce((count, line) => count + line.quantity, 0) : null;
  try { window.dispatchEvent(new Event(serverCartEvent)); } catch { /* Non-browser environment. */ }
}

export function writeGuestCart(lines: CartLine[]) {
  try {
    if (lines.length === 0) sessionStorage.removeItem(storageKey);
    else sessionStorage.setItem(storageKey, JSON.stringify(lines));
    window.dispatchEvent(new Event(storageKey));
  } catch { /* Storage may be disabled. */ }
}

export function clearGuestCart() {
  writeGuestCart([]);
  clearPendingGuestImport();
}

export function readPendingGuestImport(userId?: number): PendingGuestImport | null {
  try {
    const raw = sessionStorage.getItem(importIdKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingGuestImport;
    if (
      !parsed
      || typeof parsed.user_id !== "number"
      || typeof parsed.revision !== "number"
      || typeof parsed.mutation_id !== "string"
      || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(parsed.mutation_id)
      || !Array.isArray(parsed.lines)
      || typeof parsed.key !== "string"
    ) {
      return null;
    }
    if (userId !== undefined && parsed.user_id !== userId) {
      sessionStorage.removeItem(importIdKey);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writePendingGuestImport(pending: PendingGuestImport) {
  try {
    sessionStorage.setItem(importIdKey, JSON.stringify(pending));
  } catch { /* Storage may be disabled. */ }
}

export function clearPendingGuestImport() {
  try {
    sessionStorage.removeItem(importIdKey);
  } catch { /* Storage may be disabled. */ }
}

export function isCustomerSession(session: Session): boolean {
  return session.grants.some(g => g.id === session.grant_id && g.role === "customer");
}

function hasSessionHint(): boolean {
  try {
    return Boolean(sessionStorage.getItem("bloombite-authenticated") || localStorage.getItem("bloombite-session"));
  } catch {
    return false;
  }
}

export async function detectCustomerSession(): Promise<Session | null> {
  try {
    const session = await api<Session>("auth/session");
    return isCustomerSession(session) ? session : null;
  } catch (error) {
    if (error instanceof RequestError && (error.status === 401 || error.status === 403)) return null;
    if (hasSessionHint()) throw error;
    return null;
  }
}

export function createMutationId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch { /* Fall back below. */ }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function lineKey(line: Pick<CartLine, "restaurant_id" | "item_id" | "selections">) {
  return [line.restaurant_id, line.item_id,
    ...line.selections.map(s => s.group_id + ":" + s.choice_id).sort()].join("/");
}

export function toCartInputs(lines: Pick<CartLine, "restaurant_id" | "item_id" | "quantity" | "selections">[]): CartInput[] {
  return lines.map(line => ({
    restaurant_id: line.restaurant_id,
    item_id: line.item_id,
    quantity: line.quantity,
    selections: line.selections
      .map(({ group_id, choice_id }) => ({ group_id, choice_id }))
      .sort((a, b) => (a.group_id + ":" + a.choice_id).localeCompare(b.group_id + ":" + b.choice_id)),
  }));
}

export function sameRestaurant(a: CartLine[], b: CartLine[]): boolean {
  return a.length > 0 && b.length > 0 && a[0].restaurant_id === b[0].restaurant_id && a[0].currency === b[0].currency;
}

export function payloadKey(kind: string, lines: CartInput[]): string {
  return kind + ":" + JSON.stringify(lines);
}

export function formatRestaurantSlug(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

export function configuredLine(product: Product, slug: string, selected: Record<string, string[]>, quantity: number, amount: string): CartLine {
  const options = product.groups.flatMap(group => group.choices
    .filter(choice => selected[group.id]?.includes(choice.id))
    .map(choice => ({ group_id: group.id, choice_id: choice.id, name: choice.name })));
  return {
    restaurant_id: product.restaurant_id, restaurant_slug: slug, item_id: product.id,
    name: product.name, quantity, currency: product.price.currency, amount,
    selections: options.map(({ group_id, choice_id }) => ({ group_id, choice_id })),
    choice_names: options.map(option => option.name),
  };
}

export function combineLines(base: CartLine[], addition: CartLine):
  | { ok: true; lines: CartInput[] }
  | { ok: false; reason: "incompatible" | "limit" } {
  if (base.some(other => other.restaurant_id !== addition.restaurant_id || other.currency !== addition.currency)) {
    return { ok: false, reason: "incompatible" };
  }
  const key = lineKey(addition);
  const existing = base.find(item => lineKey(item) === key);
  const quantity = addition.quantity + (existing?.quantity ?? 0);
  if (quantity < 1 || quantity > 99) return { ok: false, reason: "limit" };
  const merged = existing
    ? base.map(item => lineKey(item) === key ? { ...item, quantity } : item)
    : [...base, addition];
  return { ok: true, lines: toCartInputs(merged) };
}

export function replaceEditedLine(base: CartLine[], editKey: string, replacement: CartLine):
  | { ok: true; lines: CartInput[]; nextQuantity: number; merged: boolean }
  | { ok: false; reason: "incompatible" | "limit" } {
  const remaining = base.filter(item => lineKey(item) !== editKey);
  if (remaining.some(other => other.restaurant_id !== replacement.restaurant_id || other.currency !== replacement.currency)) {
    return { ok: false, reason: "incompatible" };
  }
  const targetKey = lineKey(replacement);
  const match = remaining.find(item => lineKey(item) === targetKey);
  const nextQuantity = replacement.quantity + (match?.quantity ?? 0);
  if (nextQuantity < 1 || nextQuantity > 99) return { ok: false, reason: "limit" };
  const updated = match
    ? remaining.map(item => lineKey(item) === targetKey ? { ...item, quantity: nextQuantity } : item)
    : (() => {
        const index = base.findIndex(item => lineKey(item) === editKey);
        if (index === -1) return [...remaining, replacement];
        const copy = [...base];
        copy[index] = replacement;
        return copy;
      })();
  return { ok: true, lines: toCartInputs(updated), nextQuantity, merged: Boolean(match) };
}

export function mergeCartLines(saved: CartLine[], guest: CartLine[]):
  | { ok: true; lines: CartInput[] }
  | { ok: false; reason: "incompatible" | "limit" } {
  if (saved.length === 0) return { ok: true, lines: toCartInputs(guest) };
  if (guest.length === 0) return { ok: true, lines: toCartInputs(saved) };
  if (!sameRestaurant(saved, guest)) return { ok: false, reason: "incompatible" };
  const combined = new Map<string, CartInput>();
  for (const line of [...saved, ...guest]) {
    const key = lineKey(line);
    const input = toCartInputs([line])[0];
    const current = combined.get(key);
    if (current) {
      const quantity = current.quantity + input.quantity;
      if (quantity > 99) return { ok: false, reason: "limit" };
      combined.set(key, { ...current, quantity });
    } else {
      if (input.quantity < 1 || input.quantity > 99) return { ok: false, reason: "limit" };
      combined.set(key, input);
    }
  }
  return { ok: true, lines: Array.from(combined.values()) };
}

async function calculateGuest(line: Pick<CartLine, "restaurant_id" | "item_id" | "selections" | "currency">, quantity: number): Promise<string> {
  const { restaurant_id, item_id, selections } = line;
  const response = await fetch("/api/v1/guest/calculate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ restaurant_id, item_id, selections, quantity }),
  });
  if (!response.ok) throw new Error("invalid");
  const { amount, currency } = await response.json();
  if (currency !== line.currency || typeof amount !== "string" || !/^\d+\.\d{2}$/.test(amount)) {
    throw new Error("invalid");
  }
  return amount;
}

export async function addGuestLine(lines: CartLine[], line: CartLine) {
  if (lines.some(other => other.restaurant_id !== line.restaurant_id || other.currency !== line.currency)) {
    throw new Error("incompatible");
  }
  const match = lines.find(existing => lineKey(existing) === lineKey(line));
  const quantity = line.quantity + (match?.quantity ?? 0);
  if (quantity < 1 || quantity > 99) {
    throw new Error("limit");
  }
  const amount = await calculateGuest(line, quantity);
  const updated = { ...line, quantity, amount };
  const next = match ? lines.map(item => item === match ? updated : item) : [...lines, updated];
  writeGuestCart(next);
}

export async function replaceGuestCart(line: CartLine) {
  if (line.quantity < 1 || line.quantity > 99) throw new Error("limit");
  const amount = await calculateGuest(line, line.quantity);
  writeGuestCart([{ ...line, amount }]);
}

export async function setGuestLineQuantity(lines: CartLine[], targetKey: string, quantity: number) {
  if (quantity < 1 || quantity > 99) throw new Error("limit");
  const target = lines.find(item => lineKey(item) === targetKey);
  if (!target) throw new Error("missing");
  const amount = await calculateGuest(target, quantity);
  const next = lines.map(item => lineKey(item) === targetKey ? { ...item, quantity, amount } : item);
  writeGuestCart(next);
}

export function removeGuestLine(lines: CartLine[], targetKey: string) {
  const next = lines.filter(item => lineKey(item) !== targetKey);
  writeGuestCart(next);
}

export async function updateGuestLine(lines: CartLine[], editKey: string, replacement: CartLine) {
  const remaining = lines.filter(item => lineKey(item) !== editKey);
  if (remaining.some(other => other.restaurant_id !== replacement.restaurant_id || other.currency !== replacement.currency)) {
    throw new Error("incompatible");
  }
  const targetKey = lineKey(replacement);
  const match = remaining.find(item => lineKey(item) === targetKey);
  const quantity = replacement.quantity + (match?.quantity ?? 0);
  if (quantity < 1 || quantity > 99) throw new Error("limit");
  const amount = await calculateGuest(replacement, quantity);
  const updated = { ...replacement, quantity, amount };
  const next = match
    ? remaining.map(item => lineKey(item) === targetKey ? updated : item)
    : (() => {
        const index = lines.findIndex(item => lineKey(item) === editKey);
        if (index === -1) return [...remaining, updated];
        const copy = [...lines];
        copy[index] = updated;
        return copy;
      })();
  writeGuestCart(next);
}

export async function loadServerCart(): Promise<ServerCart> {
  const cart = await api<ServerCart>("account/cart");
  publishServerCart(cart);
  return cart;
}

export async function saveServerCart(mutation: Pick<PendingCartMutation, "revision" | "mutation_id" | "lines">): Promise<ServerCart> {
  const body = {
    revision: mutation.revision,
    mutation_id: mutation.mutation_id,
    lines: mutation.lines,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const cart = await api<ServerCart>("account/cart", body);
      publishServerCart(cart);
      return cart;
    } catch (error) {
      if (attempt === 0 && error instanceof RequestError && error.status === 409 && error.message === "retry") {
        continue;
      }
      throw error;
    }
  }
  throw new RequestError(409, "retry");
}

export function subtotal(lines: CartLine[]) {
  const cents = lines.reduce(
    (total, line) => amountPattern.test(line.amount) ? total + BigInt(line.amount.replace(".", "")) : total,
    BigInt(0),
  );
  return String(cents / BigInt(100)) + "." + String(cents % BigInt(100)).padStart(2, "0");
}

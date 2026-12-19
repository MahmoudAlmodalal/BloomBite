"use client";

import { useSyncExternalStore } from "react";
import type { Product } from "./catalog";

export type CartLine = {
  restaurant_id: string;
  restaurant_slug: string;
  item_id: string;
  name: Product["name"];
  quantity: number;
  selections: { group_id: string; choice_id: string }[];
  choice_names: Product["name"][];
  amount: string;
  currency: string;
};

const storageKey = "bloombite-guest-cart";

function subscribe(refresh: () => void) {
  window.addEventListener(storageKey, refresh);
  return () => window.removeEventListener(storageKey, refresh);
}

function snapshot() {
  try { return sessionStorage.getItem(storageKey); } catch { return null; }
}

export function useGuestCart(): CartLine[] {
  const value = useSyncExternalStore(subscribe, snapshot, () => null);
  try {
    const lines = value && JSON.parse(value);
    return Array.isArray(lines) ? lines : [];
  } catch { return []; }
}

export function lineKey(line: CartLine) {
  return [line.restaurant_id, line.item_id,
    ...line.selections.map(s => s.group_id + ":" + s.choice_id).sort()].join("/");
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

export async function addGuestLine(lines: CartLine[], line: CartLine) {
  const match = lines.find(existing => lineKey(existing) === lineKey(line));
  const quantity = line.quantity + (match?.quantity ?? 0);
  if (quantity > 99 || lines.some(other => other.restaurant_id !== line.restaurant_id || other.currency !== line.currency)) {
    throw new Error("incompatible");
  }
  const { restaurant_id, item_id, selections } = line;
  const response = await fetch("/api/v1/guest/calculate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ restaurant_id, item_id, selections, quantity }),
  });
  if (!response.ok) throw new Error("invalid");
  const { amount, currency } = await response.json();
  if (currency !== line.currency || typeof amount !== "string" || !/^\d+\.\d{2}$/.test(amount)) throw new Error("invalid");
  const updated = { ...line, quantity, amount };
  const next = match ? lines.map(item => item === match ? updated : item) : [...lines, updated];
  sessionStorage.setItem(storageKey, JSON.stringify(next));
  window.dispatchEvent(new Event(storageKey));
}

export function subtotal(lines: CartLine[]) {
  const cents = lines.reduce((total, line) => total + BigInt(line.amount.replace(".", "")), BigInt(0));
  return String(cents / BigInt(100)) + "." + String(cents % BigInt(100)).padStart(2, "0");
}

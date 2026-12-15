import { useSyncExternalStore } from "react";

export type CartItem = {
  id: string;
  kind: "pizza" | "burger";
  description: string;
  unitPrice: number;
  quantity: number;
};
type Cart = readonly CartItem[];

const initial: Cart = [
  { id: "pizza:medium:classic:", kind: "pizza", description: "وسط • عجينة تقليدية", unitPrice: 22, quantity: 1 },
  { id: "burger", kind: "burger", description: "لحم بقر • بطاطا", unitPrice: 25, quantity: 1 },
];
type Scope = "default" | "en-dark" | "ar-dark";

function createStore(seed: Cart, storageKey: string) {
  const listeners = new Set<() => void>();
  let snapshot = seed;
  let loaded = false;

  function getSnapshot() {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      try {
        const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
        if (Array.isArray(stored) && stored.every((x) => x !== null && typeof x === "object" &&
          typeof x.id === "string" && (x.kind === "pizza" || x.kind === "burger") && typeof x.description === "string" &&
          Number.isSafeInteger(x.unitPrice) && x.unitPrice > 0 && Number.isSafeInteger(x.quantity) && x.quantity > 0)) snapshot = stored;
      } catch { /* The local prototype can still work without session storage. */ }
    }
    return snapshot;
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function update(items: Cart) {
    snapshot = items;
    try { sessionStorage.setItem(storageKey, JSON.stringify(items)); } catch { /* Best-effort demo persistence. */ }
    for (const listener of listeners) listener();
  }

  return { getSnapshot, subscribe, update, getServerSnapshot: () => seed };
}

const stores = {
  default: createStore(initial, "bloombite-demo-cart"),
  "ar-dark": createStore(initial, "bloombite-demo-cart-ar-dark"),
  "en-dark": createStore([
    { ...initial[0], description: "Medium • Classic crust" }, { ...initial[1], description: "Beef • Fries" },
  ], "bloombite-demo-cart-en-dark"),
};

export function useDemoCart(scope: Scope = "default") {
  const store = stores[scope];
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}

export function setCartQuantity(id: string, delta: number, scope: Scope = "default") {
  const store = stores[scope];
  store.update(store.getSnapshot().map((item) => item.id === id ? { ...item, quantity: item.quantity + delta } : item).filter((item) => item.quantity > 0));
}

export function addDemoPizza(order: Omit<CartItem, "kind">, scope: Scope = "default") {
  const store = stores[scope];
  const items = store.getSnapshot();
  const existing = items.find((item) => item.id === order.id);
  store.update(existing ? items.map((item) => item.id === order.id ? { ...item, quantity: item.quantity + order.quantity } : item) : [{ ...order, kind: "pizza" }, ...items]);
}

export function cartTotals(items: Cart) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const fee = items.length ? 10 : 0;
  const discount = items.length ? 5 : 0;
  return { subtotal, fee, discount, total: subtotal + fee - discount };
}

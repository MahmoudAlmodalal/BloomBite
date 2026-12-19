import type { Product } from "./catalog";
import type { DiscoveryItem, DiscoveryProduct } from "./discovery";
import type { CartInput, CartLine, ServerCart } from "./live-cart";

export type QuickAddProductFetch =
  | { status: "ok"; product: Product }
  | { status: "missing" }
  | { status: "failed" };

export type QuickAddResult =
  | {
      status: "added";
      quantity: number;
      amount: string;
      currency: string;
      mode: "guest" | "customer";
      cart?: ServerCart;
    }
  | { status: "configure"; href: string }
  | { status: "conflict"; currentRestaurant: string }
  | { status: "unavailable" }
  | { status: "stale" }
  | { status: "limit" }
  | { status: "disabled" }
  | { status: "error" };

export type QuickAddOptions = {
  item: DiscoveryItem;
  root: string;
  cartEnabled: boolean;
  mode: "guest" | "customer";
  serverCart?: ServerCart | null;
  fetchProduct: (restaurantId: string, itemId: string) => Promise<QuickAddProductFetch>;
  readGuestCart: () => CartLine[];
  addGuestLine: (lines: CartLine[], line: CartLine) => Promise<void>;
  saveServerCart: (mutation: {
    revision: number;
    mutation_id: string;
    lines: CartInput[];
  }) => Promise<ServerCart>;
  createMutationId: () => string;
};

export function isDiscoveryProductEligible(item: DiscoveryItem): item is DiscoveryProduct {
  return (
    item.type === "product"
    && item.availability.open
    && !item.availability.paused
    && item.availability.in_stock
  );
}

export function isProductAvailable(product: Product): boolean {
  return (
    product.availability.open
    && !product.availability.paused
    && product.availability.in_stock
  );
}

export function hasRequiredChoices(product: Product): boolean {
  return product.groups.some(group => group.min > 0);
}

export function productConfigHref(root: string, item: DiscoveryProduct): string {
  return `${root}/restaurants/${item.restaurant.slug}?dish=${item.id}`;
}

function lineKey(line: Pick<CartLine, "restaurant_id" | "item_id" | "selections">) {
  return [
    line.restaurant_id,
    line.item_id,
    ...line.selections.map(s => `${s.group_id}:${s.choice_id}`).sort(),
  ].join("/");
}

function formatRestaurantSlug(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function simpleCartLine(product: Product, slug: string): CartLine {
  return {
    restaurant_id: product.restaurant_id,
    restaurant_slug: slug,
    item_id: product.id,
    name: product.name,
    quantity: 1,
    currency: product.price.currency,
    amount: product.price.amount,
    selections: [],
    choice_names: [],
  };
}

function toInputs(lines: CartLine[]): CartInput[] {
  return lines.map(line => ({
    restaurant_id: line.restaurant_id,
    item_id: line.item_id,
    quantity: line.quantity,
    selections: line.selections.map(({ group_id, choice_id }) => ({ group_id, choice_id })),
  }));
}

function isStatusError(error: unknown, status: number): boolean {
  return (
    typeof error === "object"
    && error !== null
    && "status" in error
    && (error as { status: unknown }).status === status
  );
}

export async function fetchDiscoveryProduct(
  restaurantId: string,
  itemId: string,
): Promise<QuickAddProductFetch> {
  try {
    const params = new URLSearchParams({ restaurant_id: restaurantId, item_id: itemId });
    const response = await fetch(`/api/discovery/product?${params}`, { cache: "no-store" });
    if (response.status === 404) return { status: "missing" };
    if (!response.ok) return { status: "failed" };
    const body = (await response.json()) as { product?: Product };
    if (!body || !body.product) return { status: "failed" };
    return { status: "ok", product: body.product };
  } catch {
    return { status: "failed" };
  }
}

export async function performQuickAdd(options: QuickAddOptions): Promise<QuickAddResult> {
  if (!options.cartEnabled) return { status: "disabled" };
  if (!isDiscoveryProductEligible(options.item)) return { status: "unavailable" };

  const item = options.item;
  const fetched = await options.fetchProduct(item.restaurant.id, item.id);
  if (fetched.status === "missing") return { status: "unavailable" };
  if (fetched.status !== "ok") return { status: "error" };

  const product = fetched.product;
  if (!isProductAvailable(product)) return { status: "unavailable" };
  if (hasRequiredChoices(product)) {
    return { status: "configure", href: productConfigHref(options.root, item) };
  }

  const addition = simpleCartLine(product, item.restaurant.slug);
  const targetKey = lineKey(addition);

  if (options.mode === "customer") {
    const current = options.serverCart;
    if (!current) return { status: "error" };
    if (
      current.lines.some(
        other => other.restaurant_id !== addition.restaurant_id || other.currency !== addition.currency,
      )
    ) {
      return {
        status: "conflict",
        currentRestaurant: formatRestaurantSlug(current.lines[0].restaurant_slug),
      };
    }
    const existing = current.lines.find(line => lineKey(line) === targetKey);
    const nextQuantity = 1 + (existing?.quantity ?? 0);
    if (nextQuantity < 1 || nextQuantity > 99) return { status: "limit" };

    const merged = existing
      ? current.lines.map(line => lineKey(line) === targetKey ? { ...line, quantity: nextQuantity } : line)
      : [...current.lines, addition];
    try {
      const updated = await options.saveServerCart({
        revision: current.revision,
        mutation_id: options.createMutationId(),
        lines: toInputs(merged),
      });
      const confirmed = updated.lines.find(line => lineKey(line) === targetKey);
      if (!confirmed) return { status: "error" };
      return {
        status: "added",
        quantity: confirmed.quantity,
        amount: confirmed.amount,
        currency: confirmed.currency,
        mode: "customer",
        cart: updated,
      };
    } catch (error) {
      if (isStatusError(error, 409)) return { status: "stale" };
      if (isStatusError(error, 400)) return { status: "unavailable" };
      return { status: "error" };
    }
  }

  const guestLines = options.readGuestCart();
  if (
    guestLines.some(
      other => other.restaurant_id !== addition.restaurant_id || other.currency !== addition.currency,
    )
  ) {
    return {
      status: "conflict",
      currentRestaurant: formatRestaurantSlug(guestLines[0].restaurant_slug),
    };
  }
  try {
    await options.addGuestLine(guestLines, addition);
    const confirmed = options.readGuestCart().find(line => lineKey(line) === targetKey);
    if (!confirmed) return { status: "error" };
    return {
      status: "added",
      quantity: confirmed.quantity,
      amount: confirmed.amount,
      currency: confirmed.currency,
      mode: "guest",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "incompatible") {
      const latest = options.readGuestCart();
      return {
        status: "conflict",
        currentRestaurant: latest[0] ? formatRestaurantSlug(latest[0].restaurant_slug) : "",
      };
    }
    if (message === "limit") return { status: "limit" };
    if (message === "invalid") return { status: "unavailable" };
    return { status: "error" };
  }
}

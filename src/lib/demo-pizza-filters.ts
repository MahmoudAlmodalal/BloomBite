import { resultCards, resultCardsEnglish } from "./demo-pizza-results";

export const pizzaSorts = ["default", "rating", "delivery", "price"] as const;
export const pizzaPrices = ["under25", "25to40", "over40"] as const;
export const pizzaRatings = ["all", "4.8", "4.9"] as const;

export type PizzaFilters = {
  sort: (typeof pizzaSorts)[number];
  price: (typeof pizzaPrices)[number] | null;
  rating: (typeof pizzaRatings)[number];
};
export const defaultPizzaFilters: PizzaFilters = { sort: "default", price: null, rating: "all" };

function readOption<T extends string>(options: readonly T[], value: string | null) {
  return options.find((option) => option === value);
}

export function readPizzaFilters(params: Pick<URLSearchParams, "get">): PizzaFilters {
  return {
    sort: readOption(pizzaSorts, params.get("sort")) ?? defaultPizzaFilters.sort,
    price: readOption(pizzaPrices, params.get("price")) ?? null,
    rating: readOption(pizzaRatings, params.get("rating")) ?? defaultPizzaFilters.rating,
  };
}

export function pizzaFilterParams(filters: PizzaFilters, query: string) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (filters.sort !== defaultPizzaFilters.sort) params.set("sort", filters.sort);
  if (filters.price) params.set("price", filters.price);
  if (filters.rating !== defaultPizzaFilters.rating) params.set("rating", filters.rating);
  return params;
}

export type PizzaCard = (typeof resultCards)[number] | (typeof resultCardsEnglish)[number];

export function filterPizzas(cards: readonly PizzaCard[], filters: PizzaFilters) {
  const matches = cards.filter((card) => {
    const price = Number(card.price);
    const priceMatches = !filters.price ||
      (filters.price === "under25" && price < 25) ||
      (filters.price === "25to40" && price >= 25 && price <= 40) ||
      (filters.price === "over40" && price > 40);
    return priceMatches && (filters.rating === "all" || Number(card.rating) >= Number(filters.rating));
  });
  switch (filters.sort) {
    case "rating": return matches.sort((a, b) => Number(b.rating) - Number(a.rating));
    case "delivery": return matches.sort((a, b) => Number(a.time.split("-")[0]) - Number(b.time.split("-")[0]));
    case "price": return matches.sort((a, b) => Number(a.price) - Number(b.price));
    default: return matches;
  }
}

import { resultCards, resultCardsEnglish } from "./demo-pizza-results";
import { quickPicks, type QuickPickId } from "./demo-quick-picks";

type Locale = "ar" | "en";
type Bilingual = Record<Locale, string>;
type SearchItem = {
  id: string;
  name: Bilingual;
  description: Bilingual;
  photo: string;
  unitPrice?: number;
  keywords: string;
  action: { type: "preview" } | { type: "details"; page: "/product" | "/restaurant" } | { type: "quick-add"; id: QuickPickId };
};

const pizzaKeywords = {
  pepperoni: "بيتزا pizza pepperoni",
  margherita: "بيتزا pizza margarita marguerita مارغريتا مارجريتا",
  vegetable: "بيتزا pizza veggie vegetable vegetarian خضار نباتي",
};

export const searchCatalog: readonly SearchItem[] = [
  ...resultCards.map((item, index): SearchItem => ({
    id: item.kind,
    name: { ar: item.name, en: resultCardsEnglish[index].name },
    description: { ar: item.maker, en: resultCardsEnglish[index].maker },
    photo: item.photo,
    unitPrice: Number(item.price),
    keywords: pizzaKeywords[item.kind],
    action: item.kind === "margherita" ? { type: "details", page: "/product" } : { type: "preview" },
  })),
  { ...quickPicks.burger, id: "burger", keywords: "burger beef برغر برجر برقر", action: { type: "quick-add", id: "burger" } },
  { ...quickPicks.pasta, id: "pasta", keywords: "pasta bolognese باستا معكرونة مكرونة", action: { type: "quick-add", id: "pasta" } },
  {
    id: "samboro",
    name: { ar: "سامبورو رامن", en: "Samboro Ramen" },
    description: { ar: "مطعم · ياباني، رامن ونودلز", en: "Restaurant · Japanese, ramen and noodles" },
    photo: "/bloombite/home/restaurant-ramen.png",
    keywords: "ramen noodles japanese رامن نودلز ياباني مطعم",
    action: { type: "details", page: "/restaurant" },
  },
];

export const searchMaxLength = 80;

export function cleanSearchTerm(value: string | null) {
  return (value ?? "").replace(/\s+/gu, " ").trim().slice(0, searchMaxLength).trim();
}

export type DemoSearchOrigin = "categories" | "categories-empty";

export function readDemoSearchOrigin(value: string | null): DemoSearchOrigin | undefined {
  return value === "categories" || value === "categories-empty" ? value : undefined;
}

export function demoSearchHref(root: string, query: string, origin?: DemoSearchOrigin) {
  const params = new URLSearchParams();
  const q = cleanSearchTerm(query);
  if (q) params.set("q", q);
  if (origin) params.set("from", origin);
  return `${root}/search${params.size ? `?${params}` : ""}`;
}

function normalize(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}|ـ/gu, "").replace(/ى/gu, "ي").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function findDemoItems(query: string) {
  const normalized = normalize(query);
  if (!normalized) return [];
  const words = normalized.split(" ");
  return searchCatalog.filter((item) => {
    const index = normalize(`${item.name.ar} ${item.name.en} ${item.description.ar} ${item.description.en} ${item.keywords}`).split(" ");
    return words.every((word) => index.some((token) => token.startsWith(word)));
  });
}

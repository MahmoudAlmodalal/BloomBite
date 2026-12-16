export const productSizes = [
  { id: "small", label: "صغير", caption: "24 سم" }, { id: "medium", label: "وسط", caption: "30 سم" }, { id: "large", label: "كبير", caption: "36 سم" },
] as const;
export const productDoughs = [
  { id: "crispy", label: "مقرمشة" }, { id: "classic", label: "تقليدية" }, { id: "thin", label: "رقيقة" },
] as const;
export const productExtras = [
  { id: "cheese", label: "جبنة إضافية", price: 4 }, { id: "pepperoni", label: "بيبروني", price: 5 },
  { id: "mushroom", label: "فطر", price: 3 }, { id: "olive", label: "زيتون", price: 2 },
] as const;
export const englishSizes = [
  { id: "small", label: "Small", caption: "24 cm" }, { id: "medium", label: "Medium", caption: "30 cm" }, { id: "large", label: "Large", caption: "36 cm" },
] as const;
export const englishDoughs = [
  { id: "crispy", label: "Crispy" }, { id: "classic", label: "Classic" }, { id: "thin", label: "Thin" },
] as const;
export const englishExtras = [
  { ...productExtras[0], label: "Extra cheese" }, { ...productExtras[1], label: "Pepperoni" },
  { ...productExtras[2], label: "Mushroom" }, { ...productExtras[3], label: "Olives" },
] as const;
export type ExtraId = (typeof productExtras)[number]["id"];

export function pizzaDescription(id: string, locale: "ar" | "en"): string | undefined {
  const [kind, size, crust, extras] = id.split(":");
  if (kind !== "pizza" || extras === undefined) return undefined;
  const en = locale === "en";
  const sizeLabel = (en ? englishSizes : productSizes).find((choice) => choice.id === size)?.label;
  const crustLabel = (en ? englishDoughs : productDoughs).find((choice) => choice.id === crust)?.label;
  if (!sizeLabel || !crustLabel) return undefined;
  const selected = extras.split(",");
  const names = (en ? englishExtras : productExtras).filter((extra) => selected.includes(extra.id)).map((extra) => extra.label);
  return [sizeLabel, en ? `${crustLabel} crust` : `عجينة ${crustLabel}`, ...names].join(" • ");
}

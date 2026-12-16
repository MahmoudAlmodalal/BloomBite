// Local demo catalog entries shared by Home and Cart. No live prices or availability.
export const quickPicks = {
  burger: {
    name: { ar: "برجر كلاسيك", en: "Classic Burger" },
    description: { ar: "لحم بقر • بطاطا", en: "Beef • Fries" },
    photo: "/bloombite/home/popular-burger.jpg",
    unitPrice: 25,
  },
  pasta: {
    name: { ar: "باستا بولونيز", en: "Pasta Bolognese" },
    description: { ar: "", en: "" },
    photo: "/bloombite/home/popular-pasta.jpg",
    unitPrice: 32,
  },
} as const;

export type QuickPickId = keyof typeof quickPicks;

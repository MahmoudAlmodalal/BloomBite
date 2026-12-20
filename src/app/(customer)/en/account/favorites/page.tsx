import type { Metadata } from "next";
import { FavoritesPage } from "@/components/favorites/favorites-page";

export const metadata: Metadata = { title: "BloomBite | Favorites" };
export default function Page() {
  return <FavoritesPage locale="en" theme="light" />;
}

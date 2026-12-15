import type { Metadata } from "next";
import { SearchDiscovery } from "@/components/search/search-discovery";

export const metadata: Metadata = { title: "BloomBite | Search" };

export default function EnglishSearchPage() {
  return <SearchDiscovery locale="en" englishResultsHref="/en/search/results?from=search" englishRestaurantHref="/en/restaurant?from=search" />;
}

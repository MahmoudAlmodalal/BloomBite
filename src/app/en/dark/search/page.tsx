import type { Metadata } from "next";
import { SearchDiscovery } from "@/components/search/search-discovery";

export const metadata: Metadata = { title: "BloomBite | Search" };
export default function DarkSearch() { return <SearchDiscovery locale="en" theme="dark" englishResultsHref="/en/dark/search/results?from=search" englishRestaurantHref="/en/dark/restaurant?from=search" />; }

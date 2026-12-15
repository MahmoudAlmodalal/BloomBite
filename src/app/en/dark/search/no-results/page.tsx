import type { Metadata } from "next";
import { NoResultsScreen } from "@/components/search/no-results-screen";

export const metadata: Metadata = { title: "BloomBite | No results" };
export default function DarkNoResults() { return <NoResultsScreen locale="en" theme="dark" englishCategoriesHref="/en/dark/categories?from=no-results" />; }

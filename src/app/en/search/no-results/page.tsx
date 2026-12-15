import type { Metadata } from "next";
import { NoResultsScreen } from "@/components/search/no-results-screen";

export const metadata: Metadata = { title: "BloomBite | No results" };

export default function EnglishNoResultsPage() {
  return <NoResultsScreen locale="en" englishCategoriesHref="/en/categories?from=no-results" />;
}

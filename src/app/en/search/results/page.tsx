import type { Metadata } from "next";
import { CategoryResults } from "@/components/search/category-results";

export const metadata: Metadata = { title: "BloomBite | Pizza" };

export default function EnglishResultsPage() {
  return <CategoryResults locale="en" englishProductHref="/en/product" />;
}

import type { Metadata } from "next";
import { CategoryResults } from "@/components/search/category-results";

export const metadata: Metadata = { title: "BloomBite | البيتزا" };

export default function CategoryResultsPage() {
  return <CategoryResults />;
}

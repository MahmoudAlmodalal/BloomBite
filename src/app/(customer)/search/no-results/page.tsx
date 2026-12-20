import type { Metadata } from "next";
import { NoResultsScreen } from "@/components/search/no-results-screen";

export const metadata: Metadata = { title: "BloomBite | لا توجد نتائج" };

export default function NoResultsPage() {
  return <NoResultsScreen />;
}

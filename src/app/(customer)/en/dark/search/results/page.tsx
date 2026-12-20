import type { Metadata } from "next";
import { CategoryResults } from "@/components/search/category-results";

export const metadata: Metadata = { title: "BloomBite | Pizza" };
export default function DarkCategoriesPage() { return <CategoryResults locale="en" theme="dark" />; }

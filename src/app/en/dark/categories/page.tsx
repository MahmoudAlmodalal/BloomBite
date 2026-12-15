import type { Metadata } from "next";
import { CategoriesScreen } from "@/components/categories/categories-screen";

export const metadata: Metadata = { title: "BloomBite | All categories" };
export default function DarkCategoriesPage() { return <CategoriesScreen locale="en" theme="dark" />; }

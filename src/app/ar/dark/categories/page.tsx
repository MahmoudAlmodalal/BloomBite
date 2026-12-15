import type { Metadata } from "next";
import { CategoriesScreen } from "@/components/categories/categories-screen";

export const metadata: Metadata = { title: "BloomBite |       كل الأصناف" };
export default function Page() { return <CategoriesScreen theme="dark" />; }

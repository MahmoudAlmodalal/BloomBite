import type { Metadata } from "next";
import { ProductScreen } from "@/components/product/product-screen";

export const metadata: Metadata = { title: "BloomBite | Margherita Pizza" };

export default function EnglishProductPage() {
  return <ProductScreen locale="en" />;
}

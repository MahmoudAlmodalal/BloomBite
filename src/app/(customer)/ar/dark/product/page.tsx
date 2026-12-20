import type { Metadata } from "next";
import { ProductScreen } from "@/components/product/product-screen";

export const metadata: Metadata = { title: "BloomBite | بيتزا مارغريتا" };
export default function Page() { return <ProductScreen arabicCartHref="/ar/dark/cart" theme="dark" />; }

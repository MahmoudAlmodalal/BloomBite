import { DemoFavorites } from "@/components/account/demo-favorites";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "BloomBite | Favorites" };
export default function Page() { return <DemoFavorites locale="en" theme="light" />; }

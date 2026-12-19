import type { Metadata } from "next";
import { EnglishHomeScreen } from "@/components/home/english-home-screen";

export const metadata: Metadata = { title: "BloomBite | Home" };

type SearchParams = Promise<{ preview?: string | string[] }>;

export default function EnglishHome({ searchParams }: { searchParams?: SearchParams }) {
  return <EnglishHomeScreen previewSearchParams={searchParams} />;
}

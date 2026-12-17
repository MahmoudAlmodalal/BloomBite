import type { Metadata } from "next";
import { DemoHelp } from "@/components/account/demo-help";
export const metadata: Metadata = { title: "BloomBite | المساعدة والدعم" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoHelp locale="ar" theme="dark" searchParams={searchParams} />;
}

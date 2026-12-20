import type { Metadata } from "next";
import { DemoHelp } from "@/components/account/demo-help";
export const metadata: Metadata = { title: "BloomBite | Help & support" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoHelp locale="en" theme="light" searchParams={searchParams} />;
}

import type { Metadata } from "next";
import { DemoAddresses } from "@/components/account/demo-addresses";
export const metadata: Metadata = { title: "BloomBite | Sample addresses" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoAddresses locale="en" theme="light" searchParams={searchParams} />;
}

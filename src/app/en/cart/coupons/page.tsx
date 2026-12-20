import type { Metadata } from "next";
import { DemoCoupons } from "@/components/account/demo-coupons";
export const metadata: Metadata = { title: "BloomBite | Offers & coupons" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoCoupons locale="en" theme="light" searchParams={searchParams} />;
}

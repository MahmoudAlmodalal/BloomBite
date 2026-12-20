import type { Metadata } from "next";
import { DemoCoupons } from "@/components/account/demo-coupons";
export const metadata: Metadata = { title: "BloomBite | العروض والكوبونات" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoCoupons locale="ar" theme="light" searchParams={searchParams} />;
}

import type { Metadata } from "next";
import { DemoAddresses } from "@/components/account/demo-addresses";
export const metadata: Metadata = { title: "BloomBite | معاينة خريطة العنوان" };
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DemoAddresses locale="ar" theme="dark" map searchParams={searchParams} />;
}

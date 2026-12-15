import { DarkAddressEntry } from "@/components/account/dark-addresses";
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  return <DarkAddressEntry locale="ar" searchParams={searchParams} />;
}

import type { Metadata } from "next";
import { AddressesScreen } from "@/components/account/addresses-screen";

export const metadata: Metadata = { title: "BloomBite | Saved addresses" };

export default function EnglishAddressesPage() {
  return <AddressesScreen />;
}

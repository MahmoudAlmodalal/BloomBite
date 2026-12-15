import type { Metadata } from "next";
import { AccountScreen } from "@/components/account/account-screen";

export const metadata: Metadata = { title: "BloomBite | Profile" };

export default function EnglishAccountPage() {
  return <AccountScreen />;
}

import type { Metadata } from "next";
import { SettingsScreen } from "@/components/account/settings-screen";

export const metadata: Metadata = { title: "BloomBite | Settings" };

export default function EnglishSettingsPage() {
  return <SettingsScreen />;
}

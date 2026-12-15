import type { Metadata } from "next";
import { HelpScreen } from "@/components/account/help-screen";

export const metadata: Metadata = { title: "BloomBite | Help & support" };

export default function EnglishHelpPage() {
  return <HelpScreen />;
}

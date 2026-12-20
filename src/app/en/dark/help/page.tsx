import type { Metadata } from "next";
import { LiveHelpPage } from "@/components/support/live-help-page";

export const metadata: Metadata = { title: "BloomBite | Help & support" };

export default function DarkEnglishHelpPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[]; case?: string | string[] }>;
}) {
  return <LiveHelpPage searchParams={searchParams} locale="en" theme="dark" />;
}

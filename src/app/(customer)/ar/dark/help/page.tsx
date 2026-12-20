import type { Metadata } from "next";
import { LiveHelpPage } from "@/components/support/live-help-page";

export const metadata: Metadata = { title: "BloomBite | المساعدة والدعم" };

export default function DarkArabicHelpPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[]; case?: string | string[] }>;
}) {
  return <LiveHelpPage searchParams={searchParams} locale="ar" theme="dark" />;
}

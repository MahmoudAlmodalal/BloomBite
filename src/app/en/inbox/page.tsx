import type { Metadata } from "next";
import { InboxPage } from "@/components/inbox/inbox-page";

export const metadata: Metadata = { title: "BloomBite | Inbox" };

export default function Page() {
  return <InboxPage locale="en" theme="light" />;
}

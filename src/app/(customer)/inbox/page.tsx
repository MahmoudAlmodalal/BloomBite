import type { Metadata } from "next";
import { InboxPage } from "@/components/inbox/inbox-page";

export const metadata: Metadata = { title: "BloomBite | صندوق الوارد" };

export default function Page() {
  return <InboxPage locale="ar" theme="light" />;
}

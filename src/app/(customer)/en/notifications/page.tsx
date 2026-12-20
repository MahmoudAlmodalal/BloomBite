import type { Metadata } from "next";
import { DemoNotificationsScreen } from "@/components/status/demo-notifications-screen";

export const metadata: Metadata = { title: "BloomBite | Notifications" };
export default function Page() { return <DemoNotificationsScreen locale="en" theme="light" />; }

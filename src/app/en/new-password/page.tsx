import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | New-password preview" };
export default function Page() { return <DemoAuth locale="en" theme="light" scene="new-password" />; }

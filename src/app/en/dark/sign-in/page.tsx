import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | Sign-in preview" };
export default function Page() { return <DemoAuth locale="en" theme="dark" scene="sign-in" />; }

import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | Account creation preview" };
export default function Page() { return <DemoAuth locale="en" theme="light" scene="register" />; }

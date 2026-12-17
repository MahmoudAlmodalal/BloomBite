import type { Metadata } from "next";
import { DemoLanguage } from "@/components/account/demo-language";
export const metadata: Metadata = { title: "BloomBite | Language" };
export default function Page() { return <DemoLanguage locale="en" theme="light" />; }

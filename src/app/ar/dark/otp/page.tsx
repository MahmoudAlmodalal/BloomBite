import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | معاينة رمز التحقق" };
export default function Page() { return <DemoAuth locale="ar" theme="dark" scene="otp" />; }

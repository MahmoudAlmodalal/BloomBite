import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | معاينة استعادة كلمة المرور" };
export default function Page() { return <DemoAuth locale="ar" theme="dark" scene="forgot-password" />; }

import type { Metadata } from "next";
import { DemoAuth } from "@/components/onboarding/demo-auth";
export const metadata: Metadata = { title: "BloomBite | معاينة كلمة المرور الجديدة" };
export default function Page() { return <DemoAuth locale="ar" theme="dark" scene="new-password" />; }

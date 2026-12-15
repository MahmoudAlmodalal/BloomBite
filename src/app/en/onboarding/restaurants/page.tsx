import type { Metadata } from "next";
import { OnboardingSlide } from "@/components/onboarding/onboarding-screens";

export const metadata: Metadata = { title: "BloomBite | Onboarding" };
export default function Page() { return <OnboardingSlide slide="restaurants" />; }

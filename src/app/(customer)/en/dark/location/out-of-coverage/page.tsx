import type { Metadata } from "next";
import { OutOfCoverageScreen } from "@/components/onboarding/onboarding-screens";

export const metadata: Metadata = { title: "BloomBite | Out of coverage" };
export default function DarkOutOfCoverage() { return <OutOfCoverageScreen theme="dark" />; }

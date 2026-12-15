import type { Metadata } from "next";
import { LocationPermissionScreen } from "@/components/onboarding/onboarding-screens";

export const metadata: Metadata = { title: "BloomBite | Location" };
export default function DarkLocation() { return <LocationPermissionScreen theme="dark" />; }

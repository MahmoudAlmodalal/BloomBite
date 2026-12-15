import type { Metadata } from "next";
import { EnglishHomeScreen } from "@/components/home/english-home-screen";

export const metadata: Metadata = { title: "BloomBite | Home" };
export default function EnglishHome() { return <EnglishHomeScreen />; }

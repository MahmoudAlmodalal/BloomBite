import type { Metadata } from "next";
import { RestaurantAboutScreen } from "@/components/restaurant/restaurant-info-screen";

export const metadata: Metadata = { title: "BloomBite | عن المطعم" };
export default function Page() { return <RestaurantAboutScreen locale="ar" />; }

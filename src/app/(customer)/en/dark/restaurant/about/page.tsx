import type { Metadata } from "next";
import { RestaurantAboutScreen } from "@/components/restaurant/restaurant-info-screen";

export const metadata: Metadata = { title: "BloomBite | About Samboro Ramen" };
export default function Page() { return <RestaurantAboutScreen />; }

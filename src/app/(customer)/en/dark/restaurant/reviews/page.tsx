import type { Metadata } from "next";
import { RestaurantReviewsScreen } from "@/components/restaurant/restaurant-info-screen";

export const metadata: Metadata = { title: "BloomBite | Customer reviews" };
export default function Page() { return <RestaurantReviewsScreen />; }

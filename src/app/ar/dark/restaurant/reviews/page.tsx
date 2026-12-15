import type { Metadata } from "next";
import { RestaurantReviewsScreen } from "@/components/restaurant/restaurant-info-screen";

export const metadata: Metadata = { title: "BloomBite | تقييمات العملاء" };
export default function Page() { return <RestaurantReviewsScreen locale="ar" />; }

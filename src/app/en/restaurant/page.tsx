import type { Metadata } from "next";
import { RestaurantScreen } from "@/components/restaurant/restaurant-screen";

export const metadata: Metadata = { title: "BloomBite | Samboro Ramen" };

export default function EnglishRestaurantPage() {
  return <RestaurantScreen locale="en" backHref="/en" itemHref="/en/product" />;
}

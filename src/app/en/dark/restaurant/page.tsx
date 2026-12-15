import type { Metadata } from "next";
import { RestaurantScreen } from "@/components/restaurant/restaurant-screen";

export const metadata: Metadata = { title: "BloomBite | Samboro Ramen" };
export default function DarkRestaurant() {
  return <RestaurantScreen locale="en" theme="dark" backHref="/en/dark" cartHref="/en/dark/cart" itemHref="/en/dark/product" aboutHref="/en/dark/restaurant/about" reviewsHref="/en/dark/restaurant/reviews" />;
}

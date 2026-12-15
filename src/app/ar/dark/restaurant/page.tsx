import type { Metadata } from "next";
import { RestaurantScreen } from "@/components/restaurant/restaurant-screen";

export const metadata: Metadata = { title: "BloomBite | سامبورو رامن" };
export default function Page() { return <RestaurantScreen theme="dark" backHref="/ar/dark" itemHref="/ar/dark/product" aboutHref="/ar/dark/restaurant/about" reviewsHref="/ar/dark/restaurant/reviews" />; }

import type { Metadata } from "next";
import { NotificationsDarkScreen } from "@/components/status/notifications-dark-screen";

export const metadata: Metadata = { title: "BloomBite | الإشعارات" };
export default function Page() { return <NotificationsDarkScreen locale="ar" ratingHref="/ar/dark/orders/258741/rate" trackingHref="/ar/dark/orders/258741/tracking" />; }

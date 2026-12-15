import { DarkProfile } from "@/components/account/dark-profile";
export default function Page() { return <DarkProfile locale="ar" enabled={["help", "settings", "coupons", "favorites", "payment-methods", "addresses"]} />; }

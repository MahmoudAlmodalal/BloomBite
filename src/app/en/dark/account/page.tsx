import { DarkProfile } from "@/components/account/dark-profile";
export default function Page() { return <DarkProfile enabled={["favorites", "payment-methods", "coupons", "help", "settings", "addresses"]}/>; }

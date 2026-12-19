import IdentityPage from "@/components/identity/page";
import { LiveCheckout } from "@/components/checkout/live-checkout";
export default function Page() { return <IdentityPage><LiveCheckout theme="dark" confirmedHref="/ar/dark/order-confirmed" failedHref="/ar/dark/checkout/payment-failed" /></IdentityPage>; }

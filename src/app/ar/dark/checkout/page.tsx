import IdentityPage from "@/components/identity/page";
import { CheckoutScreen } from "@/components/checkout/checkout-screen";
export default function Page() { return <IdentityPage><CheckoutScreen theme="dark" confirmedHref="/ar/dark/order-confirmed" failedHref="/ar/dark/checkout/payment-failed" /></IdentityPage>; }

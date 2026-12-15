import { Suspense } from "react";
import { DarkPaymentMethods } from "@/components/account/dark-payment-methods";

async function PaymentMethodsWithOrigin({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <DarkPaymentMethods locale="ar" back={from === "payment-failed" ? "/ar/dark/checkout/payment-failed" : undefined} />;
}
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  return <Suspense fallback={<DarkPaymentMethods locale="ar" />}><PaymentMethodsWithOrigin searchParams={searchParams} /></Suspense>;
}

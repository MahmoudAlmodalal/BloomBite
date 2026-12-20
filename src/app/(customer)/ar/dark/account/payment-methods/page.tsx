import { Suspense } from "react";
import { DemoPaymentMethods } from "@/components/account/demo-payment-methods";

async function PaymentMethodsWithOrigin({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <DemoPaymentMethods locale="ar" back={from === "payment-failed" ? "/ar/dark/checkout/payment-failed" : undefined} />;
}
export default function Page({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  return <Suspense fallback={<DemoPaymentMethods locale="ar" />}><PaymentMethodsWithOrigin searchParams={searchParams} /></Suspense>;
}

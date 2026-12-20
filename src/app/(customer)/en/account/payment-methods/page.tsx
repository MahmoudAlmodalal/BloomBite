import type { Metadata } from "next";
import { DemoPaymentMethods } from "@/components/account/demo-payment-methods";
export const metadata: Metadata = { title: "BloomBite | Payment methods" };
export default function Page() { return <DemoPaymentMethods theme="light" />; }

import type { Metadata } from "next";
import { DemoOrderDetails } from "@/components/orders/demo-order-details";

export const metadata: Metadata = { title: "BloomBite | Order details" };
export default function Page() { return <DemoOrderDetails />; }

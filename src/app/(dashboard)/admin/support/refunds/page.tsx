import { Suspense } from "react";
import { RefundQueue } from "../refund-queue";

export default function Page() {
  return <Suspense><RefundQueue finance={false} /></Suspense>;
}

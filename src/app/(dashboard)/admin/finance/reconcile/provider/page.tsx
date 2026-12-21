import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { ProviderReconcile } from "./provider-reconcile";

export default function AdminProviderReconcilePage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل مطابقة مزود الدفع…" />}>
      <ProviderReconcile />
    </Suspense>
  );
}

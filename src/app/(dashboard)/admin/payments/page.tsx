import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { ReconciliationView } from "./reconciliation-view";

export default function AdminPaymentsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل مراجعة المدفوعات…" />}>
      <ReconciliationView />
    </Suspense>
  );
}

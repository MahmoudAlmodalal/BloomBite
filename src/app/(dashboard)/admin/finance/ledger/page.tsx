import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { LedgerView } from "./ledger-view";

export default function AdminFinanceLedgerPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل دفتر المالية…" />}>
      <LedgerView />
    </Suspense>
  );
}

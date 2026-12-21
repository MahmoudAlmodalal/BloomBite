import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { HistoryView } from "./history-view";

export default function AdminFinanceHistoryPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل السجل المالي…" />}>
      <HistoryView />
    </Suspense>
  );
}

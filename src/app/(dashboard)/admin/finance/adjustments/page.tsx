import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { AdjustmentsConsole } from "./adjustments-console";

export default function AdminAdjustmentsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل التسويات المالية…" />}>
      <AdjustmentsConsole />
    </Suspense>
  );
}

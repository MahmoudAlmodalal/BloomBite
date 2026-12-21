import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { RefundsConsole } from "./refunds-console";

export default function AdminRefundsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل الاستردادات…" />}>
      <RefundsConsole />
    </Suspense>
  );
}

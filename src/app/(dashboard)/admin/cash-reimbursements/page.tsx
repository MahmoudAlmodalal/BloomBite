import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { CashReimbursementsView } from "./cash-reimbursements";

export default function AdminCashReimbursementsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل التعويضات النقدية…" />}>
      <CashReimbursementsView />
    </Suspense>
  );
}

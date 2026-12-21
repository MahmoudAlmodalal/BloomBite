import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { CaseQueue } from "./case-queue";

export default function AdminSupportPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل طلبات الدعم…" />}>
      <CaseQueue />
    </Suspense>
  );
}

import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { CaseDetail } from "./case-detail";

export default function AdminSupportDetailPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل تفاصيل الطلب…" />}>
      <CaseDetail />
    </Suspense>
  );
}

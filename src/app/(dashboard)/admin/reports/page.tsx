import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { ReviewReports } from "./review-reports";

export default function AdminReviewReportsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل بلاغات التقييمات…" />}>
      <ReviewReports />
    </Suspense>
  );
}

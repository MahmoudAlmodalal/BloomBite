import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { AuditHistory } from "./audit-history";

export default function AdminAuditPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل سجل التدقيق…" />}>
      <AuditHistory />
    </Suspense>
  );
}

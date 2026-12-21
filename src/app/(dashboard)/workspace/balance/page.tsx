import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { DriverBalancePage } from "./driver-balance-page";

export default function WorkspaceBalancePage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل رصيد الورديات…" />}>
      <DriverBalancePage />
    </Suspense>
  );
}

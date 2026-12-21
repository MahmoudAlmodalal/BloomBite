import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { DispatchConsole } from "./dispatch-console";

export default function AdminDeliveryPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل إدارة التوصيل…" />}>
      <DispatchConsole />
    </Suspense>
  );
}

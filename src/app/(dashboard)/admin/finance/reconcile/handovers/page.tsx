import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { HandoversView } from "./handovers";

export default function AdminHandoversPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل تسليمات النقد…" />}>
      <HandoversView />
    </Suspense>
  );
}

import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { KitchenWorkspace } from "./kitchen-workspace";

export default function WorkspaceKitchenPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل شاشة المطبخ…" />}>
      <KitchenWorkspace />
    </Suspense>
  );
}

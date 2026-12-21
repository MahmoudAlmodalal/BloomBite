import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { WorkspaceZones } from "./workspace-zones";

export default function WorkspaceZonesPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل مناطق التوصيل…" />}>
      <WorkspaceZones />
    </Suspense>
  );
}

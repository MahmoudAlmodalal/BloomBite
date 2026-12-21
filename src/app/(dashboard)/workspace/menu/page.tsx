import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { WorkspaceMenu } from "./workspace-menu";

export default function WorkspaceMenuPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل قائمة المطعم…" />}>
      <WorkspaceMenu />
    </Suspense>
  );
}

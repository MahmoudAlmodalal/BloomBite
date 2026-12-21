import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { StaffTeamManager } from "./staff-manager";

export default function AdminStaffPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل فريق المنصة…" />}>
      <StaffTeamManager />
    </Suspense>
  );
}

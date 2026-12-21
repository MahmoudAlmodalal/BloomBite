import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { RosterManager } from "./roster-manager";

export default function AdminDriversPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل قائمة السائقين والأساطيل…" />}>
      <RosterManager />
    </Suspense>
  );
}

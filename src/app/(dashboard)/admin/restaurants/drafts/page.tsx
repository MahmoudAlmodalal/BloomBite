import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { RestaurantDraftEditor } from "./restaurant-draft-editor";

export default function AdminRestaurantDraftsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل محرر المسودات…" />}>
      <RestaurantDraftEditor />
    </Suspense>
  );
}

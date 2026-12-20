import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { RestaurantsQueue } from "@/components/dashboard/restaurants-queue";

export default function AdminRestaurantsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل قائمة المطاعم…" />}>
      <RestaurantsQueue />
    </Suspense>
  );
}

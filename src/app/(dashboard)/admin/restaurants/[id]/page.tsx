import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { RestaurantDetail } from "@/components/dashboard/restaurant-detail";

export default function AdminRestaurantDetailPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل تفاصيل المطعم…" />}>
      <RestaurantDetail />
    </Suspense>
  );
}

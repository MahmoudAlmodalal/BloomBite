import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { OrdersSearchView } from "./orders-search";

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل الطلبات…" />}>
      <OrdersSearchView />
    </Suspense>
  );
}

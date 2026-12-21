import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { CustomerLookup } from "./customer-lookup";

export default function AdminCustomersPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل البحث عن عميل…" />}>
      <CustomerLookup />
    </Suspense>
  );
}

import { Suspense } from "react";
import { LoadingState } from "@/components/dashboard/feedback";
import { TermsConsole } from "./terms-console";

export default function AdminFinanceTermsPage() {
  return (
    <Suspense fallback={<LoadingState label="جارٍ تحميل شروط التسوية…" />}>
      <TermsConsole />
    </Suspense>
  );
}

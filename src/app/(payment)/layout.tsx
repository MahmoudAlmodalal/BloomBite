import { SessionBoundary } from "@/components/identity/session-boundary";
import type { ReactNode } from "react";

export default function PaymentLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SessionBoundary />
      {children}
    </>
  );
}

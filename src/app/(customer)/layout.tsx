import { DestinationProvider } from "@/components/delivery/destination";
import { SessionBoundary } from "@/components/identity/session-boundary";
import type { ReactNode } from "react";

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SessionBoundary />
      <DestinationProvider>{children}</DestinationProvider>
    </>
  );
}

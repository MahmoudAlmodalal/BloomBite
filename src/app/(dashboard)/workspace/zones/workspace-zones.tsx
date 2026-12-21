"use client";

import { useWorkspaceShell } from "@/components/dashboard";
import { DeliveryZonesEditor } from "@/components/identity/zones";

export function WorkspaceZones() {
  const { session, activeGrant, accountHref } = useWorkspaceShell();

  return (
    <DeliveryZonesEditor
      key={`${session.id}:${activeGrant.id}`}
      user={session}
      grant={activeGrant}
      accountHref={accountHref}
    />
  );
}

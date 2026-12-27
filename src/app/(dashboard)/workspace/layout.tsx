import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { isRolloutEnabled } from "@/lib/rollout";
import { WorkspaceShell } from "@/components/dashboard/workspace-shell";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main aria-busy="true" />}>
      <WorkspaceNavigation>{children}</WorkspaceNavigation>
    </Suspense>
  );
}

async function WorkspaceNavigation({ children }: { children: ReactNode }) {
  await connection();
  const promotions = isRolloutEnabled("promotions", process.env.DASHBOARD_ROLLOUT_GROUPS);
  return <WorkspaceShell promotions={promotions}>{children}</WorkspaceShell>;
}

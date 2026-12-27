import type { ReactNode } from "react";
import { connection } from "next/server";
import { isRolloutEnabled } from "@/lib/rollout";
import { WorkspaceShell } from "@/components/dashboard/workspace-shell";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  await connection();
  const promotions = isRolloutEnabled("promotions", process.env.DASHBOARD_ROLLOUT_GROUPS);
  return <WorkspaceShell promotions={promotions}>{children}</WorkspaceShell>;
}

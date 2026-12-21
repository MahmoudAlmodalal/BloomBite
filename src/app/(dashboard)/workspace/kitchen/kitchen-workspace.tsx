"use client";

import Link from "next/link";
import { AccessDeniedState, LoadingState } from "@/components/dashboard/feedback";
import { useWorkspaceShell } from "@/components/dashboard/workspace-shell";
import { KitchenQueue } from "@/components/identity/kitchen-queue";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./kitchen-workspace.module.css";

function isKitchenRole(role: string): boolean {
  return role === "owner" || role === "manager" || role === "kitchen";
}

export function KitchenWorkspace() {
  const { session, scope, activeGrant, en, accountHref, switching } = useWorkspaceShell();

  if (switching) {
    return (
      <LoadingState
        label={en ? "Switching workspace…" : "جارٍ تبديل مساحة العمل…"}
      />
    );
  }

  const allowed =
    scope.role === "restaurant" &&
    activeGrant.role === "restaurant" &&
    activeGrant.id === scope.id &&
    isKitchenRole(activeGrant.member_role);

  if (!allowed) {
    return (
      <AccessDeniedState
        title={en ? "Kitchen access restricted" : "الوصول إلى شاشة المطبخ مقيّد"}
        description={
          en
            ? "Switch to an active restaurant workspace with owner, manager, or kitchen access to operate live orders."
            : "بدّل إلى مساحة عمل مطعم نشطة بصلاحية مالك أو مدير أو مطبخ لإدارة الطلبات المباشرة."
        }
        code="403"
        action={
          <div className={shellStyles.compactActions}>
            <Link className={shellStyles.utilityLink} href="/workspace">
              {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
            </Link>
            <a className={shellStyles.utilityLink} href={accountHref}>
              {en ? "Go to account" : "الذهاب إلى حسابي"}
            </a>
          </div>
        }
      />
    );
  }

  return (
    <div className={shellStyles.stack}>
      <nav
        className={shellStyles.compactActions}
        aria-label={en ? "Kitchen workspace links" : "روابط مساحة المطبخ"}
      >
        <Link className={shellStyles.utilityLink} href="/workspace">
          {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
        </Link>
        <a className={shellStyles.utilityLink} href={accountHref}>
          {en ? "Account tools" : "أدوات الحساب"}
        </a>
      </nav>

      <div className={styles.surface}>
        <KitchenQueue
          key={`kitchen-${session.id}-${activeGrant.id}`}
          user={session}
          grant={activeGrant}
        />
      </div>
    </div>
  );
}

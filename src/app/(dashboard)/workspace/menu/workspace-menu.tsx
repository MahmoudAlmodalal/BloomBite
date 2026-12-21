"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { StatusBadge } from "@/components/dashboard/detail";
import { AccessDeniedState, NoticeBanner } from "@/components/dashboard/feedback";
import { memberRoleText } from "@/components/dashboard/workspace-controls";
import { useWorkspaceShell } from "@/components/dashboard/workspace-shell";
import { MenuEditor } from "@/components/identity/menu-editor";
import { Operations } from "@/components/identity/operations";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./workspace-menu.module.css";

export function WorkspaceMenu() {
  const { session, scope, activeGrant, en, accountHref } = useWorkspaceShell();
  const scopeMatches =
    scope.role === "restaurant" &&
    activeGrant.role === "restaurant" &&
    scope.id === activeGrant.id;
  const memberRole = scopeMatches ? scope.member_role : "";
  const canManageStock =
    memberRole === "owner" || memberRole === "manager" || memberRole === "kitchen";
  const canEditMenu = memberRole === "owner" || memberRole === "manager";
  const isOwner = memberRole === "owner";

  const scopeKey = `${session.id}:${scope.id}:${memberRole}`;
  const scopeKeyRef = useRef(scopeKey);
  const [published, setPublished] = useState<{ scopeKey: string; revision: number }>({
    scopeKey: "",
    revision: 0,
  });

  useEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);

  const publishedRevision = published.scopeKey === scopeKey ? published.revision : 0;

  if (!canManageStock) {
    return (
      <AccessDeniedState
        title={en ? "Menu access denied" : "لا توجد صلاحية لإدارة القائمة"}
        description={
          en
            ? "Only restaurant owners, managers, and kitchen staff can open menu and stock operations."
            : "يمكن لمالكي المطعم ومدرائه وفريق المطبخ فقط فتح إدارة القائمة والمخزون."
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

  const roleLabel = memberRoleText(memberRole, en);
  const scopeDescription = isOwner
    ? en
      ? "Manage drafts, bilingual menu items, options, photos, stock, opening hours, and temporary order pauses for the active restaurant."
      : "أدر المسودات وعناصر القائمة باللغتين والخيارات والصور والمخزون وساعات العمل وإيقاف الطلبات مؤقتًا للمطعم النشط."
    : canEditMenu
      ? en
        ? "Edit bilingual menu items, options, photos, and stock for the active restaurant. Opening hours and order pauses remain owner-only."
        : "عدّل عناصر القائمة باللغتين والخيارات والصور والمخزون للمطعم النشط. ساعات العمل وإيقاف الطلبات متاحان للمالك فقط."
      : en
        ? "Mark published dishes sold out or restore stock for the active restaurant."
        : "حدّد الأطباق المنشورة كنافدة أو أعد توفيرها للمطعم النشط.";

  return (
    <div className={styles.page}>
      <section className={baseStyles.surfaceCard} aria-label={en ? "Menu workspace context" : "سياق إدارة القائمة"}>
        <div className={styles.headerRow}>
          <div className={baseStyles.cardHeader}>
            <h2 className={baseStyles.cardTitle}>
              {en ? "Menu and service operations" : "إدارة القائمة والتشغيل"}
            </h2>
            <p className={baseStyles.cardDescription}>{scopeDescription}</p>
          </div>
          {roleLabel && <StatusBadge tone="brand">{roleLabel}</StatusBadge>}
        </div>

        <nav
          className={styles.navLinks}
          aria-label={en ? "Restaurant workspace links" : "روابط مساحة عمل المطعم"}
        >
          <Link className={shellStyles.utilityLink} href="/workspace">
            {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
          </Link>
          <a className={shellStyles.utilityLink} href={accountHref}>
            {en ? "Restaurant tools & team" : "أدوات المطعم والفريق"}
          </a>
        </nav>

        {!isOwner && (
          <NoticeBanner tone="info">
            {canEditMenu
              ? en
                ? "Opening hours and temporary order pauses require an owner grant."
                : "ساعات العمل وإيقاف الطلبات مؤقتًا تتطلب صلاحية مالك المطعم."
              : en
                ? "Kitchen access covers stock availability only. Menu editing, hours, and pauses are restricted."
                : "صلاحية المطبخ مخصصة لتوفر المخزون فقط. تعديل القائمة وساعات العمل وإيقاف الطلبات غير متاحة."}
          </NoticeBanner>
        )}
      </section>

      {canEditMenu && (
        <section className={styles.panel} aria-label={en ? "Menu editor" : "محرر القائمة"}>
          <MenuEditor
            key={`menu-${scopeKey}`}
            user={session}
            grant={scope}
            onPublished={revision => {
              const originScope = scopeKey;
              setPublished(current =>
                scopeKeyRef.current === originScope
                  ? { scopeKey: originScope, revision }
                  : current,
              );
            }}
          />
        </section>
      )}

      <section className={styles.panel} aria-label={en ? "Service operations" : "عمليات التشغيل"}>
        <Operations
          key={`ops-${scopeKey}`}
          user={session}
          grant={scope}
          publishedRevision={publishedRevision}
        />
      </section>
    </div>
  );
}

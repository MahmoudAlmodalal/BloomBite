"use client";

import { Icon } from "@/components/ui/icon";
import { appRoot } from "@/components/identity/api";
import { DetailGrid, LtrValue, StatusBadge, type StatusTone } from "./detail";
import { EmptyState } from "./feedback";
import { useAdminShell } from "./admin-shell";
import {
  ADMIN_GROUP_LABELS,
  ADMIN_GROUP_ORDER,
  getAdminSectionMeta,
  type AdminSectionGroupKey,
} from "./admin-sections";
import { buildDashboardSectionHref } from "./paths";
import type { AdminSection } from "./api";
import styles from "./shell-views.module.css";

export function AdminOverview() {
  const { session, overview, en } = useAdminShell();
  const { capabilities, rollout_groups: rolloutGroups, sections } = overview;

  const grouped = new Map<AdminSectionGroupKey, AdminSection[]>();
  for (const groupKey of ADMIN_GROUP_ORDER) {
    grouped.set(groupKey, []);
  }
  for (const section of sections) {
    const meta = getAdminSectionMeta(section);
    grouped.get(meta.groupKey)?.push(section);
  }

  const rolloutSet = new Set(rolloutGroups);

  const capabilityBadges: Array<{ key: string; label: string; tone: StatusTone }> = [];
  if (capabilities.can_manage) {
    capabilityBadges.push({
      key: "can_manage",
      label: en ? "Platform admin" : "مدير المنصة",
      tone: "brand",
    });
  }
  if (capabilities.operations) {
    capabilityBadges.push({
      key: "operations",
      label: en ? "Operations" : "العمليات",
      tone: "info",
    });
  }
  if (capabilities.support) {
    capabilityBadges.push({
      key: "support",
      label: en ? "Support" : "الدعم",
      tone: "success",
    });
  }
  if (capabilities.finance) {
    capabilityBadges.push({
      key: "finance",
      label: en ? "Finance" : "المالية",
      tone: "warning",
    });
  }
  if (capabilities.platform_dispatch) {
    capabilityBadges.push({
      key: "platform_dispatch",
      label: en ? "Platform dispatch" : "توصيل المنصة",
      tone: "neutral",
    });
  }

  return (
    <div className={styles.stack}>
      <DetailGrid
        title={en ? "Active platform session" : "جلسة المنصة النشطة"}
        description={
          en
            ? "Only tools allowed by your active platform grant and MFA-verified session appear below."
            : "تظهر أدناه فقط الأدوات المسموح بها لصلاحية المنصة النشطة والجلسة الموثقة."
        }
        columns={3}
        items={[
          {
            key: "email",
            label: en ? "Signed in as" : "الحساب النشط",
            value: <LtrValue>{session.email}</LtrValue>,
          },
          {
            key: "security",
            label: en ? "Security status" : "حالة الأمان",
            value: (
              <StatusBadge tone="success" icon="Lock">
                {en ? "MFA verified" : "التحقق الثنائي مفعّل"}
              </StatusBadge>
            ),
          },
          {
            key: "tools-count",
            label: en ? "Permitted tools" : "الأدوات المتاحة",
            value: <LtrValue mono>{String(sections.length)}</LtrValue>,
          },
          {
            key: "capabilities",
            label: en ? "Active capabilities" : "الصلاحيات النشطة",
            span: "full",
            value:
              capabilityBadges.length > 0 ? (
                <div className={styles.badgeRow}>
                  {capabilityBadges.map(badge => (
                    <StatusBadge key={badge.key} tone={badge.tone}>
                      {badge.label}
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                <span>{en ? "No module capabilities assigned" : "لا توجد صلاحيات مفعّلة"}</span>
              ),
          },
        ]}
      />

      {sections.length === 0 ? (
        <EmptyState
          title={en ? "No platform tools assigned" : "لا توجد أدوات منصة مخصّصة"}
          description={
            en
              ? "Your platform grant is active, but no operational, support, finance, or admin permissions are enabled yet."
              : "صلاحية المنصة نشطة، لكن لم تُفعّل بعد أي صلاحيات تشغيل أو دعم أو مالية أو إدارة."
          }
          action={
            <a className={styles.utilityLink} href={`${appRoot(session.language, session.theme)}/account`}>
              {en ? "Go to account" : "الذهاب إلى حسابي"}
            </a>
          }
        />
      ) : (
        ADMIN_GROUP_ORDER.map(groupKey => {
          const items = grouped.get(groupKey) ?? [];
          if (items.length === 0) return null;
          return (
            <section key={groupKey} className={styles.sectionGroup}>
              <h2 className={styles.sectionGroupHeading}>
                {en ? ADMIN_GROUP_LABELS[groupKey].en : ADMIN_GROUP_LABELS[groupKey].ar}
              </h2>
              <div className={styles.cardsGrid}>
                {items.map(section => {
                  const meta = getAdminSectionMeta(section);
                  const isNextRoute = rolloutSet.has(section.group);
                  const href = buildDashboardSectionHref(
                    section,
                    rolloutGroups,
                    session.grant_id,
                  );
                  return (
                    <article key={section.key} className={styles.moduleCard}>
                      <div className={styles.moduleCardTop}>
                        <div className={styles.moduleCardHeader}>
                          <span className={styles.moduleIcon} aria-hidden="true">
                            <Icon name={meta.icon} size="md" />
                          </span>
                          <StatusBadge tone={isNextRoute ? "info" : "neutral"}>
                            {isNextRoute
                              ? en
                                ? "Next.js"
                                : "واجهة حديثة"
                              : en
                                ? "Legacy console"
                                : "اللوحة الحالية"}
                          </StatusBadge>
                        </div>
                        <h3 className={styles.moduleTitle}>
                          {en ? meta.labelEn : meta.labelAr}
                        </h3>
                        <p className={styles.moduleDescription}>
                          {en ? meta.descEn : meta.descAr}
                        </p>
                      </div>
                      <div className={styles.moduleFooter}>
                        <a className={styles.primaryLink} href={href}>
                          <span>{en ? "Open" : "فتح"}</span>
                          <Icon
                            name={en ? "ChevronRightPlain" : "ChevronLeft"}
                            size="sm"
                          />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

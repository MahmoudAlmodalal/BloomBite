"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useAdminShell } from "../admin-shell";
import { useWorkspaceShell } from "../workspace-shell";
import { AccessDeniedState, EmptyState } from "../feedback";
import { DataTable } from "../table";
import { DetailGrid, LtrValue, Money, StatusBadge } from "../detail";
import styles from "../shell-views.module.css";
import { Board, client, type Scope, type Schemas } from "./board";
import { OfferForm, Review } from "./offer";

export function OwnerPromotions() {
  const { session, activeGrant, en } = useWorkspaceShell();
  if (activeGrant.role !== "restaurant" || activeGrant.member_role !== "owner") {
    return <AccessDeniedState title={en ? "Owner access required" : "يتطلب صلاحية المالك"} />;
  }
  return <Campaigns owner en={en} grant={activeGrant.id} user={session.id} />;
}

export function StaffPromotions() {
  const { session, activeGrant, en } = useAdminShell();
  return <Campaigns owner={false} en={en} grant={activeGrant.id} user={session.id} />;
}

function Campaigns({ owner, ...scope }: Scope & { owner: boolean }) {
  const { en, grant, user } = scope;
  const params = useSearchParams();
  const status = params.get("status") || undefined;
  const page = params.get("page") || undefined;
  const campaign = params.get("campaign_id") || undefined;
  const usage = params.get("view") === "usage";
  const route = owner ? "/workspace/promotions" : "/admin/promotions";
  const load = useCallback(
    (signal: AbortSignal, saved?: Schemas["CampaignBoard"]) =>
      client.GET(owner ? "/workspace/promotions/board" : "/staff/promotions", {
        signal,
        params: {
          query: {
            grant_id: grant,
            status,
            page,
            campaign_id: saved?.selected?.id ?? campaign,
            view: usage ? "usage" : undefined,
          },
          header: { "X-Identity-ID": user },
        },
      }),
    [owner, grant, user, status, page, campaign, usage],
  );
  function href(values: Record<string, string>) {
    return route + "?" + new URLSearchParams(values).toString();
  }
  const filter = { status: status ?? "", page: page ?? "1" };
  const usageLabel = en ? "Usage and budgets" : "الاستخدام والميزانيات";
  const title = en ? "Promotions" : "العروض";
  return (
    <Board<Schemas["CampaignBoard"]>
      key={[grant, user, status, page, campaign, usage].join(":")}
      load={load}
      refreshAfterSave={Boolean(status || (page && page !== "1"))}
      en={en}
      user={user}
    >
      {(controls) => {
        const { data } = controls;
        const { selected } = data;
        const empty = <EmptyState title={en ? "No matching offers" : "لا توجد عروض مطابقة"} />;
        return (
          <>
            <div className={styles.switcherBar}>
              <h1 className={styles.sectionGroupHeading}>{usage ? usageLabel : title}</h1>
              <StatusBadge tone={data.enabled ? "success" : "warning"}>
                {data.enabled
                  ? en
                    ? "Live offers enabled"
                    : "العروض المباشرة مفعلة"
                  : en
                    ? "Live offers disabled"
                    : "العروض المباشرة معطلة"}
              </StatusBadge>
              <Link
                className={styles.utilityLink}
                href={href({
                  ...filter,
                  ...(selected && { campaign_id: selected.id }),
                  ...(!usage && { view: "usage" }),
                })}
              >
                {usage ? title : usageLabel}
              </Link>
              {selected && (
                <Link className={styles.utilityLink} href={href(filter)}>
                  {en ? "Back to queue" : "العودة للقائمة"}
                </Link>
              )}
            </div>
            {!usage && selected && <History en={en} campaign={selected} />}
            {!usage &&
              (owner ? (
                <OfferForm {...scope} {...controls} key={selected?.id + ":" + selected?.revision} />
              ) : (
                <Review {...scope} {...controls} />
              ))}
            <nav className={styles.compactActions} aria-label={en ? "Filter status" : "تصفية الحالة"}>
              {[{ id: "", label: en ? "All" : "الكل" }, ...data.statuses].map((option) => (
                <Link
                  key={option.id}
                  className={option.id === data.status ? styles.primaryLink : styles.utilityLink}
                  aria-current={option.id === data.status ? "page" : undefined}
                  href={href({ status: option.id, ...(usage ? { view: "usage" } : {}) })}
                >
                  {option.label}
                </Link>
              ))}
            </nav>
            {usage ? (
              <DataTable
                rows={data.usage}
                caption={usageLabel}
                getRowKey={(row) => row.id}
                emptyState={empty}
                wide
                columns={[
                  {
                    key: "name",
                    header: en ? "Offer" : "العرض",
                    cell: (row) => (
                      <Link className={styles.tableLink} href={href({ ...filter, campaign_id: row.id })}>
                        <LtrValue>{row.code}</LtrValue> · {row.restaurant_name} · v{row.version_number}
                      </Link>
                    ),
                  },
                  {
                    key: "status",
                    header: en ? "Status" : "الحالة",
                    cell: (row) => data.statuses.find((s) => s.id === row.status)?.label,
                  },
                  {
                    key: "reserved",
                    header: en ? "Reserved" : "محجوز",
                    cell: (row) => (
                      <LtrValue>
                        {row.reserved_count} · <Money value={row.reserved_amount} currency={row.currency ?? undefined} />
                      </LtrValue>
                    ),
                  },
                  {
                    key: "used",
                    header: en ? "Consumed" : "مستهلك",
                    cell: (row) => (
                      <LtrValue>
                        {row.consumed_count} · <Money value={row.consumed_amount} currency={row.currency ?? undefined} />
                      </LtrValue>
                    ),
                  },
                  {
                    key: "budget",
                    header: en ? "Total used / budget" : "المستخدم / الميزانية",
                    cell: (row) => (
                      <LtrValue>
                        <Money value={row.used_amount} /> /{" "}
                        <Money value={row.budget} currency={row.currency ?? undefined} fallback="—" />
                      </LtrValue>
                    ),
                  },
                  {
                    key: "uses",
                    header: en ? "Uses / limit" : "الاستخدام / الحد",
                    cell: (row) => (
                      <bdi>
                        {row.used_count} / {row.max_uses ?? "∞"}
                      </bdi>
                    ),
                  },
                  {
                    key: "account",
                    header: en ? "Per account" : "لكل حساب",
                    cell: (row) => row.per_account_limit ?? "∞",
                  },
                  {
                    key: "left",
                    header: en ? "Remaining" : "المتبقي",
                    cell: (row) => (
                      <>
                        <LtrValue>
                          {row.remaining_uses ?? "∞"} ·{" "}
                          <Money value={row.remaining_budget} currency={row.currency ?? undefined} fallback="—" />
                        </LtrValue>
                        {(row.budget_exhausted || row.uses_exhausted) && (
                          <StatusBadge tone="warning">{en ? "Exhausted" : "نفد"}</StatusBadge>
                        )}
                      </>
                    ),
                  },
                ]}
              />
            ) : (
              <DataTable
                rows={data.campaigns}
                caption={title}
                getRowKey={(row) => row.id}
                emptyState={empty}
                mobileStacked
                columns={[
                  {
                    key: "code",
                    header: en ? "Code" : "الرمز",
                    cell: (row) => (
                      <Link className={styles.tableLink} href={href({ ...filter, campaign_id: row.id })}>
                        <LtrValue>{row.code}</LtrValue>
                      </Link>
                    ),
                  },
                  { key: "restaurant", header: en ? "Restaurant" : "المطعم", cell: (row) => row.restaurant },
                  {
                    key: "status",
                    header: en ? "Status" : "الحالة",
                    cell: (row) => (
                      <>
                        {row.status_label} {row.expired && (en ? "Expired" : "منتهي")}
                      </>
                    ),
                  },
                  { key: "revision", header: en ? "Revision" : "المراجعة", cell: (row) => row.revision },
                  {
                    key: "funding",
                    header: en ? "Platform / restaurant" : "المنصة / المطعم",
                    cell: (row) => (
                      <bdi>
                        {row.platform}% / {row.merchant}%
                      </bdi>
                    ),
                  },
                ]}
              />
            )}
            {data.pages > 1 && !(usage && campaign) && (
              <nav className={styles.paginationBar}>
                {[data.page - 1, data.page + 1]
                  .filter((n) => n > 0 && n <= data.pages)
                  .map((n) => (
                    <Link
                      key={n}
                      className={styles.utilityLink}
                      href={href({
                        status: data.status,
                        page: String(n),
                        ...(usage ? { view: "usage" } : {}),
                      })}
                    >
                      {n < data.page ? (en ? "Previous" : "السابق") : en ? "Next" : "التالي"} · {n}/
                      {data.pages}
                    </Link>
                  ))}
              </nav>
            )}
          </>
        );
      }}
    </Board>
  );
}

function History({ en, campaign }: { en: boolean; campaign: Schemas["CampaignDetail"] }) {
  const t = (english: string, arabic: string) => (en ? english : arabic);
  return (
    <>
      <h2 className={styles.sectionGroupHeading}>
        <LtrValue>{campaign.code}</LtrValue> · {campaign.restaurant} · {campaign.status_label} · #{campaign.revision}
      </h2>
      {campaign.decision_reason && <p>{campaign.decision_reason}</p>}
      {campaign.versions.map((v) => (
        <DetailGrid
          key={v.id}
          title={t(v.title_en, v.title_ar) + " · v" + v.number}
          description={t(v.terms_en, v.terms_ar)}
          items={[
            {
              key: "translation",
              label: en ? <bdi lang="ar">{v.title_ar}</bdi> : <bdi lang="en">{v.title_en}</bdi>,
              value: en ? <bdi lang="ar">{v.terms_ar}</bdi> : <bdi lang="en">{v.terms_en}</bdi>,
              span: "full",
            },
            {
              key: "status",
              label: t("Status", "الحالة"),
              value: (
                <>
                  {v.status_label} {campaign.active_version_id === v.id && t("· Active", "· نشط")} {v.reason}
                </>
              ),
            },
            {
              key: "benefit",
              label: t("Discount", "الخصم"),
              value: v.benefit_type === "percentage" ? (
                <>
                  <LtrValue>{v.benefit_value}%</LtrValue> · {t("Cap", "الحد")}{" "}
                  <Money value={v.benefit_cap} currency={v.currency} fallback="—" />
                </>
              ) : (
                <Money value={v.benefit_value} currency={v.currency} />
              ),
            },
            {
              key: "min",
              label: t("Minimum spend", "الحد الأدنى"),
              value: <Money value={v.min_spend} currency={v.currency} />,
            },
            {
              key: "dates",
              label: t("Period", "الفترة"),
              value: (
                <LtrValue>
                  {v.active_from} – {v.active_until}
                </LtrValue>
              ),
            },
            {
              key: "budget",
              label: t("Budget", "الميزانية"),
              value: <Money value={v.budget} currency={v.currency} />,
            },
            {
              key: "funding",
              label: t("Platform / restaurant", "المنصة / المطعم"),
              value: (
                <bdi>
                  {v.platform_funding_percent}% / {v.restaurant_funding_percent}%
                </bdi>
              ),
            },
            {
              key: "limits",
              label: t("Uses / per account", "الاستخدامات / لكل حساب"),
              value: (
                <bdi>
                  {v.max_uses ?? "∞"} / {v.per_account_limit ?? "∞"}
                </bdi>
              ),
            },
            { key: "restaurants", label: t("Restaurants", "المطاعم"), value: v.restaurants.join(", ") },
            { key: "items", label: t("Items", "الأصناف"), value: v.items.join(", ") || t("All", "الكل") },
          ]}
        />
      ))}
      <DataTable
        caption={t("Offer history", "سجل العرض")}
        rows={campaign.events}
        mobileStacked
        getRowKey={(e) => e.created_at + e.action}
        columns={[
          { key: "time", header: t("Time", "الوقت"), cell: (e) => <LtrValue>{e.created_at}</LtrValue> },
          { key: "event", header: t("Action", "الإجراء"), cell: (e) => e.action },
          {
            key: "change",
            header: t("Status", "الحالة"),
            cell: (e) => [e.from, e.to].filter(Boolean).join(" → "),
          },
          { key: "reason", header: t("Reason", "السبب"), cell: (e) => e.reason },
        ]}
      />
    </>
  );
}

"use client";

import Image from "next/image";
import { useCallback, useState } from "react";
import { useAdminShell, FormCard, FormField, EmptyState, LtrValue, StatusBadge } from "@/components/dashboard";
import { Board, Choice, client, type Schemas, type Controls } from "@/components/dashboard/promotions/board";
import { Button } from "@/components/ui/button";
import styles from "@/components/dashboard/shell-views.module.css";

type BannerBoard = Schemas["BannerBoard"];
const fields = {
  title_en: ["English title", "العنوان بالإنجليزية"],
  title_ar: ["Arabic title", "العنوان بالعربية"],
  image_url_en: ["English image (HTTPS)", "صورة الإنجليزية (HTTPS)"],
  image_url_ar: ["Arabic image (HTTPS)", "صورة العربية (HTTPS)"],
  starts_at: ["Starts (ISO 8601)", "البداية (ISO 8601)"],
  ends_at: ["Ends (ISO 8601)", "النهاية (ISO 8601)"],
  sort_order: ["Sort order", "الترتيب"],
};

export default function BannersPage() {
  const { en, session, activeGrant } = useAdminShell();
  const user = session.id;
  const grant = activeGrant.id;
  const load = useCallback(
    (signal: AbortSignal) =>
      client.GET("/staff/banners", {
        params: { query: { grant_id: grant }, header: { "X-Identity-ID": user } },
        signal,
      }),
    [grant, user],
  );
  return (
    <Board<BannerBoard> key={user + ":" + grant} load={load} en={en} user={user}>
      {(controls) => <Banners {...controls} en={en} grant={grant} />}
    </Board>
  );
}

function Banners({ data, busy, save, en, grant }: Controls<BannerBoard> & { en: boolean; grant: number }) {
  const [id, setId] = useState("");
  const selected = data.banners.find((b) => b.banner_id === id);
  const title = en ? "Banners" : "اللافتات";
  function submit(payload: Omit<Schemas["BannerChange"], "grant_id">) {
    save((header) =>
      client.POST("/staff/banners", { params: { header }, body: { ...payload, grant_id: grant } }),
    );
  }
  return (
    <>
      <h1 className={styles.sectionGroupHeading}>{title}</h1>
      <FormCard
        key={selected ? selected.banner_id + ":" + selected.updated_at : "new:" + data.banners.length}
        title={selected ? (en ? "Edit banner" : "تعديل اللافتة") : en ? "New banner" : "لافتة جديدة"}
        description={
          en
            ? "Use dates with a time zone and an approved offer."
            : "استخدم تواريخ تتضمن المنطقة الزمنية وعرضًا معتمدًا."
        }
        busy={busy}
        noValidate={false}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          submit({
            ...Object.fromEntries(form),
            action: selected ? "update" : "create",
            ...(selected && { banner_id: selected.banner_id, updated_at: selected.updated_at }),
            is_active: form.has("is_active"),
          });
        }}
        actions={
          <>
            <Button type="submit" loading={busy}>
              {en ? "Save banner" : "حفظ اللافتة"}
            </Button>
            {selected && (
              <Button variant="outline" onClick={() => setId("")}>
                {en ? "Cancel" : "إلغاء"}
              </Button>
            )}
          </>
        }
      >
        <Choice
          name="campaign_id"
          label={en ? "Campaign" : "الحملة"}
          value={selected?.campaign_id}
          options={data.campaigns}
        />
        <Choice
          name="restaurant_id"
          label={en ? "Restaurant" : "المطعم"}
          value={selected?.restaurant_id}
          options={data.restaurants}
        />
        <Choice
          name="item_id"
          label={en ? "Item" : "الصنف"}
          value={selected?.item_id}
          options={data.items}
          blank={en ? "Restaurant page" : "صفحة المطعم"}
        />
        {(Object.keys(fields) as (keyof typeof fields)[]).map((name) => (
          <FormField key={name} id={name} label={fields[name][en ? 0 : 1]} required>
            {(props) => (
              <input
                {...props}
                name={name}
                defaultValue={selected?.[name] ?? (name === "sort_order" ? 0 : "")}
                type={name.startsWith("image_") ? "url" : name === "sort_order" ? "number" : "text"}
                dir={name === "title_ar" ? "rtl" : "ltr"}
              />
            )}
          </FormField>
        ))}
        <label>
          <input type="checkbox" name="is_active" defaultChecked={selected?.is_active ?? true} />{" "}
          {en ? "Active" : "نشطة"}
        </label>
      </FormCard>
      {!data.banners.length && <EmptyState title={en ? "No banners yet" : "لا توجد لافتات بعد"} />}
      <div className={styles.cardsGrid}>
        {data.banners.map((banner) => (
          <article className={styles.moduleCard} key={banner.banner_id}>
            <h2 className={styles.moduleTitle}>
              <LtrValue>{banner.code}</LtrValue> · {banner.restaurant} {banner.item}
            </h2>
            <StatusBadge tone={banner.is_active ? "success" : "neutral"}>
              {banner.is_active ? (en ? "Active" : "نشطة") : en ? "Inactive" : "معطلة"} · #{banner.sort_order}
            </StatusBadge>
            {(["en", "ar"] as const).map((locale) => (
              <div key={locale} lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
                <Image
                  unoptimized
                  width={160}
                  height={80}
                  style={{ maxWidth: "100%", objectFit: "contain" }}
                  referrerPolicy="no-referrer"
                  src={locale === "ar" ? banner.image_url_ar : banner.image_url_en}
                  alt={locale === "ar" ? banner.title_ar : banner.title_en}
                />
                <p>{locale === "ar" ? banner.title_ar : banner.title_en}</p>
              </div>
            ))}
            <LtrValue>
              {banner.starts_at} – {banner.ends_at}
            </LtrValue>
            <div className={styles.compactActions}>
              <Button
                disabled={busy}
                onClick={() => {
                  setId(banner.banner_id);
                  requestAnimationFrame(() => document.getElementById("campaign_id")?.focus());
                }}
              >
                {en ? "Edit" : "تعديل"}
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  submit({
                    action: "toggle",
                    banner_id: banner.banner_id,
                    updated_at: banner.updated_at,
                  })
                }
              >
                {banner.is_active ? (en ? "Disable" : "تعطيل") : en ? "Enable" : "تفعيل"}
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

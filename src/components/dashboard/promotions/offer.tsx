import { Button } from "@/components/ui/button";
import { FormCard, FormField } from "../form";
import { Choice, client, type Controls, type Schemas, type Scope } from "./board";

type Props = Scope & Controls<Schemas["CampaignBoard"]>;
const fields = {
  code: ["Offer code", "رمز العرض"],
  title_en: ["English title", "العنوان بالإنجليزية"],
  title_ar: ["Arabic title", "العنوان بالعربية"],
  terms_en: ["English terms", "الشروط بالإنجليزية"],
  terms_ar: ["Arabic terms", "الشروط بالعربية"],
  active_from: ["Starts (ISO 8601)", "البداية (ISO 8601)"],
  active_until: ["Ends (ISO 8601)", "النهاية (ISO 8601)"],
  min_spend: ["Minimum spend", "الحد الأدنى للطلب"],
  currency: ["Currency", "العملة"],
  benefit_value: ["Discount value", "قيمة الخصم"],
  benefit_cap: ["Cap for percentage discounts", "الحد الأقصى للخصم النسبي"],
  budget: ["Budget", "الميزانية"],
  max_uses: ["Maximum uses", "أقصى عدد للاستخدامات"],
  per_account_limit: ["Uses per account", "عدد الاستخدامات لكل حساب"],
  platform_funding_percent: ["Platform funding (%)", "تمويل المنصة (%)"],
  restaurant_funding_percent: ["Restaurant funding (%)", "تمويل المطعم (%)"],
};

export function OfferForm({ data, en, grant, busy, save }: Props) {
  const { selected, values } = data;
  if (!values || selected?.status === "submitted") return null;
  const selection = selected ? { campaign_id: selected.id, revision: selected.revision } : {};
  function submit(body: Omit<Schemas["OwnerCampaignChange"], "grant_id">) {
    save((header) =>
      client.POST("/workspace/promotions/board", {
        params: { header },
        body: { ...body, ...selection, grant_id: grant },
      }),
    );
  }
  return (
    <>
      {selected?.versions[0]?.status === "draft" && (
        <Button disabled={busy} onClick={() => submit({ action: "submit" })}>
          {en ? "Submit for review" : "إرسال للمراجعة"}
        </Button>
      )}
      <FormCard
        title={en ? "Offer details" : "تفاصيل العرض"}
        busy={busy}
        noValidate={false}
        description={
          en
            ? "Include a time zone on both dates. Funding shares must total 100%."
            : "أضف المنطقة الزمنية للتاريخين. يجب أن يكون مجموع نسب التمويل 100٪."
        }
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          submit({
            ...Object.fromEntries(form),
            eligible_restaurant_ids: form.getAll("eligible_restaurant_ids").map(String),
            eligible_item_ids: form.getAll("eligible_item_ids").map(String),
            action: selected ? "save" : "create",
          });
        }}
        actions={
          <Button type="submit" loading={busy}>
            {selected ? (en ? "Save draft" : "حفظ المسودة") : en ? "Create draft" : "إنشاء مسودة"}
          </Button>
        }
      >
        {(Object.keys(fields) as (keyof typeof fields)[]).map((name) => (
          <FormField
            key={name}
            id={name}
            label={fields[name][en ? 0 : 1]}
            required={!["max_uses", "per_account_limit", "benefit_cap"].includes(name)}
          >
            {(props) => {
              const common = {
                ...props,
                name,
                defaultValue: values[name],
                dir: name.endsWith("_ar") ? "rtl" : "ltr",
              };
              return name.startsWith("terms_") ? (
                <textarea {...common} maxLength={2000} />
              ) : (
                <input
                  {...common}
                  readOnly={Boolean(selected && name === "code")}
                  placeholder={name.startsWith("active_") ? "2027-06-01T00:00:00Z" : undefined}
                />
              );
            }}
          </FormField>
        ))}
        <FormField id="benefit_type" label={en ? "Discount type" : "نوع الخصم"}>
          {(props) => (
            <select {...props} name="benefit_type" defaultValue={values.benefit_type}>
              <option value="fixed">{en ? "Fixed amount" : "مبلغ ثابت"}</option>
              <option value="percentage">{en ? "Percentage" : "نسبة مئوية"}</option>
            </select>
          )}
        </FormField>
        <Choice
          name="eligible_restaurant_ids"
          label={en ? "Eligible restaurants" : "المطاعم المؤهلة"}
          value={values.eligible_restaurant_ids}
          options={data.restaurants}
        />
        <Choice
          name="eligible_item_ids"
          label={en ? "Eligible items (empty for all)" : "الأصناف المؤهلة (اتركها فارغة للكل)"}
          value={values.eligible_item_ids}
          options={data.items}
        />
      </FormCard>
    </>
  );
}

export function Review({ data, en, grant, busy, save }: Props) {
  const campaign = data.selected;
  if (!campaign) return null;
  const action =
    campaign.status === "submitted"
      ? "approve"
      : campaign.status === "approved" && campaign.active_version_id
        ? "pause"
        : campaign.can_resume
          ? "resume"
          : null;
  if (!action) return null;
  const labels = {
    approve: en ? "Approve" : "اعتماد",
    pause: en ? "Pause" : "إيقاف مؤقت",
    resume: en ? "Resume" : "استئناف",
  };
  function decide(decision: Schemas["ReviewCampaignChange"]["action"], reason = "") {
    if (!campaign) return;
    save((header) =>
      client.POST("/staff/promotions", {
        params: { header },
        body: {
          grant_id: grant,
          campaign_id: campaign.id,
          revision: campaign.revision,
          action: decision,
          reason,
        },
      }),
    );
  }
  return (
    <>
      <FormCard
        key={action}
        title={en ? "Review decision" : "قرار المراجعة"}
        busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          decide(action, String(new FormData(event.currentTarget).get("reason")));
        }}
        actions={<Button type="submit">{labels[action]}</Button>}
      >
        <FormField id="decision-note" label={en ? "Decision note (optional)" : "ملاحظة القرار (اختياري)"}>
          {(props) => <textarea {...props} name="reason" maxLength={500} />}
        </FormField>
      </FormCard>
      {action === "approve" && (
        <FormCard
          title={en ? "Return the offer" : "إرجاع العرض"}
          busy={busy}
          noValidate={false}
          onSubmit={(event) => {
            event.preventDefault();
            decide("reject", String(new FormData(event.currentTarget).get("reason")));
          }}
          actions={
            <Button variant="destructive" type="submit">
              {en ? "Reject" : "رفض"}
            </Button>
          }
        >
          <FormField id="reason" label={en ? "Rejection reason" : "سبب الرفض"} required>
            {(props) => <textarea {...props} name="reason" maxLength={500} />}
          </FormField>
        </FormCard>
      )}
    </>
  );
}

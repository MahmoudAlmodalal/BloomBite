"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, replaceSession, RequestError, type Grant, type MemberRole, type Session } from "./api";
import { useAction } from "./action";
import styles from "./restaurant.module.css";

export const membershipLabels: Record<MemberRole, [string, string]> = {
  owner: ["Owner", "مالك"],
  manager: ["Manager", "مدير"],
  kitchen: ["Kitchen", "المطبخ"],
};

const states = {
  draft: ["Draft", "مسودة"],
  submitted: ["Submitted", "قيد المراجعة"],
  returned: ["Returned", "معاد للتعديل"],
  approved: ["Approved", "معتمد"],
};

const warnings: Record<string, [string, string]> = {
  incomplete_profile: ["Complete your listing and contact details.", "أكمل بيانات المطعم ومعلومات التواصل."],
  no_owner: ["No active owner.", "لا يوجد مالك نشط."],
  no_menu: ["No menu items are visible.", "لا توجد أصناف ظاهرة في القائمة."],
  ordering_unavailable: ["Ordering is unavailable.", "خدمة الطلب غير متاحة."],
  unpublished: ["This restaurant is private.", "المطعم غير منشور."],
  suspended: ["The platform has suspended this listing.", "علّقت المنصة نشر هذا المطعم."],
};

type Listing = {
  slug: string;
  revision: number;
  state: keyof typeof states;
  reason: string;
  published: boolean;
  suspended: boolean;
  pending_publication: boolean;
  warnings: string[];
  name_ar?: string;
  name_en?: string;
  description_ar?: string;
  description_en?: string;
  email?: string;
  phone?: string;
};

type WorkspaceProps = { user: Session; grant: Grant };

export function useWorkspaceData<T>(path: string, { user, grant }: WorkspaceProps) {
  const [data, setData] = useState<T>();
  const [offline, setOffline] = useState(false);
  const en = user.language === "en";
  useEffect(() => {
    let current = true;
    api<T>(`workspace/${path}?grant_id=${grant.id}`, undefined, user.id)
      .then(value => { if (current) setData(value); })
      .catch(error => {
        if (!current) return;
        if (error instanceof RequestError && [401, 403].includes(error.status)) {
          replaceSession("/sign-in");
        } else setOffline(true);
      });
    return () => { current = false; };
  }, [path, grant.id, user.id]);
  const placeholder = offline ?
    <button type="button" onClick={() => location.reload()}>{en ? "Retry" : "حاول مجددًا"}</button> :
    <p>{en ? "Loading…" : "جارٍ التحميل…"}</p>;
  return { data, setData, placeholder };
}

export function RestaurantWorkspace({ user, grant }: WorkspaceProps) {
  const { data: profile, setData, placeholder } = useWorkspaceData<Listing>("profile", { user, grant });
  const en = user.language === "en";
  const index = en ? 0 : 1;
  const { run, busy, feedback, setNotice } = useAction(en, true);
  if (!profile) return placeholder;
  const owner = grant.member_role === "owner";
  const title = en ? "Restaurant profile" : "ملف المطعم";

  function save(event: FormEvent<HTMLFormElement>, current: Listing) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit";
    void run(async () => {
      const modified = Object.entries(fields).some(([key, value]) => current[key as keyof Listing] !== value);
      let revision = current.revision;
      if (!submit || modified) {
        const saved = await api<Listing>("workspace/profile", {
          grant_id: grant.id, revision, ...fields,
        }, user.id);
        setData(saved);
        revision = saved.revision;
      }
      if (submit) {
        const submitted = await api<Listing>("workspace/submit", { grant_id: grant.id, revision }, user.id);
        setData(submitted);
      } else setNotice(en ? "Draft saved." : "تم حفظ المسودة.");
    });
  }

  return <section className={styles.workspace} data-restaurant="">
    <header>
      <h2>{title}</h2>
      <span className={styles.status}>{states[profile.state][index]}</span>
    </header>
    <div className={styles.summary}>
      <strong dir="ltr">{profile.slug}</strong>
      {profile.published && !profile.suspended && <p>{en ? "Published" : "منشور"}</p>}
      {profile.pending_publication && <p>{en ? "Approved changes are waiting for publication." : "التعديلات المعتمدة بانتظار النشر."}</p>}
      {profile.warnings.map(code => <p key={code}>{warnings[code]?.[index]}</p>)}
    </div>
    {profile.reason && <div className={styles.review}>
      <strong>{en ? "Review feedback" : "ملاحظات المراجعة"}</strong>
      <p dir="auto">{profile.reason}</p>
    </div>}
    {owner && <form aria-label={title} method="post" noValidate onSubmit={event => save(event, profile)}>
      <fieldset className={styles.fields} disabled={busy || profile.state === "submitted"}>
        <label>{en ? "Arabic name" : "الاسم بالعربية"}
          <input name="name_ar" dir="rtl" lang="ar" maxLength={150} defaultValue={profile.name_ar} />
        </label>
        <label>{en ? "English name" : "الاسم بالإنجليزية"}
          <input name="name_en" dir="ltr" lang="en" maxLength={150} defaultValue={profile.name_en} />
        </label>
        <label>{en ? "Arabic description" : "الوصف بالعربية"}
          <textarea name="description_ar" dir="rtl" lang="ar" maxLength={4000} rows={4} defaultValue={profile.description_ar} />
        </label>
        <label>{en ? "English description" : "الوصف بالإنجليزية"}
          <textarea name="description_en" dir="ltr" lang="en" maxLength={4000} rows={4} defaultValue={profile.description_en} />
        </label>
        <label>{en ? "Contact email" : "البريد الإلكتروني للتواصل"}
          <input type="email" name="email" dir="ltr" maxLength={254} defaultValue={profile.email} />
        </label>
        <label>{en ? "Contact phone" : "هاتف التواصل"}
          <input type="tel" name="phone" dir="ltr" maxLength={31} defaultValue={profile.phone} />
        </label>
      </fieldset>
      {profile.state === "approved" && <p>{en ?
        "Saving a new draft requires a fresh review. Published details stay visible." :
        "تحتاج المسودة الجديدة إلى مراجعة أخرى. تبقى البيانات المنشورة ظاهرة."}</p>}
      {profile.state !== "submitted" && <nav>
        <button type="submit" value="save" disabled={busy}>{en ? "Save draft" : "حفظ المسودة"}</button>
        {profile.state !== "approved" &&
          <button type="submit" value="submit" disabled={busy}>{en ? "Submit for review" : "إرسال للمراجعة"}</button>}
      </nav>}
      {feedback}
    </form>}
    {(owner || grant.member_role === "manager") && <DeliveryAreas user={user} grant={grant} />}
    {owner && <Team user={user} grant={grant} />}
  </section>;
}

type Zone = {
  id: number;
  name: string;
  revision: number;
  selected_mode: string;
  options: { mode: "platform" | "merchant"; fee: string; minimum_subtotal: string; currency: string }[];
};

function DeliveryAreas({ user, grant }: WorkspaceProps) {
  const { data, setData, placeholder } = useWorkspaceData<{ zones: Zone[] }>("delivery", { user, grant });
  const en = user.language === "en";
  const { busy, run, feedback, setNotice, reset } = useAction(en, true);
  if (!data) return placeholder;

  function save(zone: Zone, mode: string) {
    void run(async () => {
      try {
        setData(await api("workspace/delivery", {
          grant_id: grant.id, zone_id: zone.id, revision: zone.revision, mode,
        }, user.id));
        setNotice(en ? "Delivery saved." : "تم حفظ إعدادات التوصيل.");
      } catch (error) {
        if (!(error instanceof RequestError) || error.status !== 409) throw error;
        setData(await api(`workspace/delivery?grant_id=${grant.id}`, undefined, user.id));
        throw error;
      }
    }, en ? "This delivery option is no longer available." : "خيار التوصيل هذا لم يعد متاحًا.");
  }

  return <fieldset className={styles.workspace} disabled={busy}>
    <h2>{en ? "Delivery areas" : "مناطق التوصيل"}</h2>
    {!data.zones.length && <p>{en ? "No approved delivery areas." : "لا توجد مناطق توصيل معتمدة."}</p>}
    {data.zones.map(zone => <ZoneEditor key={zone.id + "-" + zone.revision}
      zone={zone} en={en} save={save} reset={reset} />)}
    {feedback}
  </fieldset>;
}

function ZoneEditor({ zone, en, save, reset }: {
  zone: Zone; en: boolean; save: (zone: Zone, mode: string) => void; reset: () => void;
}) {
  const [mode, setMode] = useState(zone.selected_mode);
  const terms = zone.options.find(option => option.mode === mode);
  return <form method="post" onSubmit={event => { event.preventDefault(); save(zone, mode); }}>
    <label><bdi>{zone.name}</bdi>
      <select value={mode} onChange={event => { reset(); setMode(event.target.value); }}>
        <option value="">{en ? "No delivery" : "بدون توصيل"}</option>
        {zone.options.map(option => <option key={option.mode} value={option.mode}>
          {option.mode === "merchant" ? (en ? "Restaurant delivery" : "توصيل المطعم") :
            (en ? "Platform delivery" : "توصيل المنصة")}
        </option>)}
      </select>
    </label>
    {terms && <p>{en ? "Fee" : "الرسوم"} <bdi>{terms.fee} {terms.currency}</bdi>
      {" · "}{en ? "Minimum" : "الحد الأدنى"} <bdi>{terms.minimum_subtotal} {terms.currency}</bdi></p>}
    <button type="submit">{en ? "Save delivery" : "حفظ التوصيل"}</button>
  </form>;
}

type Member = { id: number; email: string; member_role: MemberRole; revision: number };

function Team({ user, grant }: WorkspaceProps) {
  const { data, setData, placeholder } = useWorkspaceData<{ members: Member[] }>("team", { user, grant });
  const en = user.language === "en";
  const { busy, run, feedback, setNotice } = useAction(en, true);
  if (!data) return placeholder;

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    void run(async () => {
      await api("workspace/team/invite", { grant_id: grant.id, ...fields }, user.id);
      form.reset();
      setNotice(en ? "Invitation sent." : "أُرسلت الدعوة.");
    }, en ? "Check the team email and role." : "تحقق من بريد الموظف ودوره.");
  }

  function remove(member: Member) {
    if (!window.confirm(en ? `Remove ${member.email} from this restaurant?` : `إزالة ${member.email} من هذا المطعم؟`)) return;
    void run(async () => {
      await api("workspace/team/remove", {
        grant_id: grant.id, member_id: member.id, member_revision: member.revision,
      }, user.id);
      setData(current => current && { members: current.members.filter(item => item.id !== member.id) });
      setNotice(en ? "Team member removed." : "تمت إزالة الموظف.");
    });
  }

  return <fieldset className={styles.workspace} disabled={busy}>
    <h2>{en ? "Team" : "الفريق"} · {data.members.length}</h2>
    <ul>
      {data.members.map(member => <li key={member.id} className={styles.member}>
        <div>
          <strong>{membershipLabels[member.member_role][en ? 0 : 1]}</strong>
          <p dir="ltr">{member.email}</p>
        </div>
        {member.member_role !== "owner" &&
          <button type="button" onClick={() => remove(member)}>{en ? "Remove" : "إزالة"}</button>}
      </li>)}
    </ul>
    <form method="post" onSubmit={invite} noValidate>
      <div className={styles.fields}>
        <label>{en ? "Team email" : "بريد الموظف"}
          <input type="email" name="email" maxLength={254} dir="ltr" required />
        </label>
        <label>{en ? "Team role" : "دور الموظف"}
          <select name="member_role">
            <option value="kitchen">{en ? "Kitchen" : "المطبخ"}</option>
            <option value="manager">{en ? "Manager" : "مدير"}</option>
          </select>
        </label>
      </div>
      <button type="submit">{en ? "Send invitation" : "إرسال الدعوة"}</button>
      {feedback}
    </form>
  </fieldset>;
}

"use client";

import { useEffect, useState } from "react";
import { useAction } from "./action";
import { replaceSession, RequestError, type Grant, type Session } from "./api";
import {
  readWorkspaceHours,
  readWorkspacePause,
  readWorkspaceStock,
  updateWorkspaceHours,
  updateWorkspacePause,
  updateWorkspaceStock,
  type WorkspaceHoursResponse,
  type WorkspaceHoursWindow,
  type WorkspacePauseResponse,
} from "./menu-api";
import styles from "./restaurant.module.css";

type Props = { user: Session; grant: Grant };

function useOperationData<T>(
  load: (grantId: number, userId: number, signal: AbortSignal) => Promise<T>,
  { user, grant }: Props,
) {
  const [data, setData] = useState<T>();
  const [offline, setOffline] = useState(false);
  const en = user.language === "en";
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    load(grant.id, user.id, controller.signal)
      .then(value => { if (current) setData(value); })
      .catch(error => {
        if (!current || (error instanceof Error && error.name === "AbortError")) return;
        if (error instanceof RequestError && [401, 403].includes(error.status)) {
          replaceSession("/sign-in");
        } else setOffline(true);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [load, grant.id, user.id]);
  const placeholder = offline ?
    <button type="button" onClick={() => location.reload()}>{en ? "Retry" : "حاول مجددًا"}</button> :
    <p>{en ? "Loading…" : "جارٍ التحميل…"}</p>;
  return { data, setData, placeholder };
}

export function Operations({ user, grant, publishedRevision }: Props & { publishedRevision: number }) {
  return <section className={styles.workspace} data-restaurant="">
    {grant.member_role === "owner" && <>
      <Pause user={user} grant={grant} />
      <Hours user={user} grant={grant} />
    </>}
    <KitchenStock key={publishedRevision} user={user} grant={grant} />
  </section>;
}

function KitchenStock({ user, grant }: Props) {
  const en = user.language === "en";
  const { data, setData, placeholder } = useOperationData(readWorkspaceStock, { user, grant });
  const { run, busy, feedback } = useAction(en, true);
  if (!data) return placeholder;

  return <fieldset disabled={busy}>
    <h2>{en ? "Kitchen stock" : "مخزون المطبخ"}</h2>
    {data.items.length === 0 ? <p>{en ? "No published dishes." : "لا توجد أطباق منشورة."}</p> :
      <ul>
        {data.items.map(item => <li key={item.id} className={styles.member}>
          <div>
            <strong>{item.name[user.language]}</strong>
            <p>{item.in_stock ? (en ? "In stock" : "متوفر") : (en ? "Sold out" : "نفدت الكمية")}</p>
          </div>
          <button type="button" onClick={() => run(async () => {
            setData(await updateWorkspaceStock({
              grant_id: grant.id, item_id: item.id, in_stock: !item.in_stock,
            }, user.id));
          })}>
            {item.in_stock ? (en ? "Mark sold out" : "تحديد كنافد") : (en ? "Restore stock" : "إعادة التوفير")}
          </button>
        </li>)}
      </ul>}
    {feedback}
  </fieldset>;
}

function Pause({ user, grant }: Props) {
  const en = user.language === "en";
  const { data, setData, placeholder } = useOperationData<WorkspacePauseResponse>(readWorkspacePause, { user, grant });
  const { run, busy, feedback } = useAction(en, true);
  if (!data) return placeholder;

  return <fieldset disabled={busy}>
    <h2>{en ? "Order intake" : "استقبال الطلبات"}</h2>
    {data.paused && <strong role="status">{en ? "Ordering paused." : "استقبال الطلبات متوقف مؤقتًا."}</strong>}
    <p>{en ? "Customers can still browse. Resuming keeps your hours and stock settings." :
      "يمكن للعملاء تصفح القائمة دائمًا. عند الاستئناف تظل ساعات العمل وحالة المخزون كما هي."}</p>
    <button type="button" onClick={() => run(async () => {
      setData(await updateWorkspacePause({
        grant_id: grant.id, paused: !data.paused,
      }, user.id));
    })}>
      {data.paused ? (en ? "Resume ordering" : "استئناف الطلبات") : (en ? "Pause ordering" : "إيقاف الطلبات مؤقتًا")}
    </button>
    {feedback}
  </fieldset>;
}

type Window = WorkspaceHoursWindow | null;
type Schedule = WorkspaceHoursResponse;
const weekdays = {
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  ar: ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};

function Service({ label, value, onChange, en }: {
  label: string; value: Window; onChange: (value: Window) => void; en: boolean;
}) {
  const mode = !value ? "closed" : value.start === "00:00" && value.end === "00:00" ? "all" : "custom";
  return <>
    <label>{label}
      <select aria-label={en ? label + " service" : "الدوام " + label} value={mode}
        onChange={event => onChange(event.target.value === "closed" ? null :
          event.target.value === "all" ? { start: "00:00", end: "00:00" } : { start: "09:00", end: "17:00" })}>
        <option value="closed">{en ? "Closed" : "مغلق"}</option>
        <option value="all">{en ? "Open all day" : "مفتوح طوال اليوم"}</option>
        <option value="custom">{en ? "Set times" : "تحديد الوقت"}</option>
      </select>
    </label>
    {mode === "custom" && value && <div className={styles.fields}>
      <label>{en ? "Opens" : "يفتح"}
        <input type="time" aria-label={en ? label + " opens" : "يفتح " + label} required value={value.start}
          onChange={event => onChange({ ...value, start: event.target.value })} />
      </label>
      <label>{en ? "Closes" : "يغلق"}
        <input type="time" aria-label={en ? label + " closes" : "يغلق " + label} required value={value.end}
          onChange={event => onChange({ ...value, end: event.target.value })} />
      </label>
    </div>}
  </>;
}

function Hours({ user, grant }: Props) {
  const { data, setData, placeholder } = useOperationData(readWorkspaceHours, { user, grant });
  const en = user.language === "en";
  return <details>
    <summary>{en ? "Opening hours" : "ساعات العمل"}</summary>
    {data ? <HoursEditor user={user} grant={grant} initial={data} onSaved={setData} /> : placeholder}
  </details>;
}

function HoursEditor({ user, grant, initial, onSaved }: Props & {
  initial: Schedule; onSaved: (value: Schedule) => void;
}) {
  const en = user.language === "en";
  const [weekly, setWeekly] = useState(initial.weekly);
  const [dates, setDates] = useState(() => Object.entries(initial.exceptions).map(([day, hours]) => ({ day, hours })));
  const { run, busy, feedback, setNotice } = useAction(en, true);
  const duplicate = new Set(dates.map(row => row.day)).size !== dates.length;
  return <form onSubmit={event => {
    event.preventDefault();
    if (duplicate) return;
    const timezone = String(new FormData(event.currentTarget).get("timezone") ?? "");
    void run(async () => {
      onSaved(await updateWorkspaceHours({
        grant_id: grant.id, revision: initial.revision, timezone, weekly,
        exceptions: Object.fromEntries(dates.map(({ day, hours }) => [day, hours])),
      }, user.id));
      setNotice(en ? "Hours saved." : "حُفظت ساعات العمل.");
    }, en ? "Check your time zone and opening times." : "تحقق من المنطقة الزمنية وساعات العمل.");
  }}>
    <fieldset disabled={busy}>
      <label>{en ? "Time zone" : "المنطقة الزمنية"}
        <input name="timezone" dir="ltr" defaultValue={initial.timezone} required maxLength={100} />
      </label>
      <p>{en ? "Use a time zone such as Asia/Hebron. An earlier closing time means service continues overnight." :
        "استخدم منطقة زمنية مثل Asia/Hebron. إذا سبق وقت الإغلاق وقت الفتح، يستمر الدوام إلى اليوم التالي."}</p>
      {weekly.map((hours, i) => <Service key={i} label={weekdays[user.language][i]} en={en} value={hours}
        onChange={value => setWeekly(weekly.map((previous, j) => j === i ? value : previous))} />)}
      <h2>{en ? "Date exceptions" : "استثناءات التواريخ"}</h2>
      <p>{en ? "An exception replaces all hours on that date, including service from the night before." :
        "يستبدل الاستثناء كل ساعات هذا اليوم، بما فيها الدوام الممتد من الليلة السابقة."}</p>
      {dates.map((row, i) => <fieldset className={styles.summary} key={i}>
        <label>{en ? "Exception date" : "تاريخ الاستثناء"}
          <input type="date" required value={row.day} onChange={event => setDates(dates.map((entry, j) =>
            j === i ? { ...entry, day: event.target.value } : entry))} />
        </label>
        <Service label={en ? "Exception" : "الاستثناء"} en={en} value={row.hours}
          onChange={hours => setDates(dates.map((entry, j) => j === i ? { ...entry, hours } : entry))} />
        <button type="button" onClick={() => setDates(dates.filter((_, j) => j !== i))}>
          {en ? "Remove exception" : "حذف الاستثناء"}
        </button>
      </fieldset>)}
      {duplicate && <p role="alert">{en ? "Each date must be unique." : "لا يمكن تكرار التاريخ."}</p>}
      <button type="button" onClick={() => setDates([...dates, { day: "", hours: null }])}>
        {en ? "Add exception" : "إضافة استثناء"}
      </button>
      <button type="submit" disabled={duplicate}>{en ? "Save hours" : "حفظ ساعات العمل"}</button>
      {feedback}
    </fieldset>
  </form>;
}

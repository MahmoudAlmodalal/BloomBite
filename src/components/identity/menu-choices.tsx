import type { Product } from "@/lib/catalog";
import styles from "./menu.module.css";

type PublishedGroup = Product["groups"][number];
type Choice = Omit<PublishedGroup["choices"][number], "id"> & { id: string | null };
export type DraftGroup = Omit<PublishedGroup, "id" | "choices"> & { id: string | null; choices: Choice[] };

function newChoice(): Choice {
  return { id: null, name: { en: "", ar: "" }, available: true, delta: "0.00" };
}

function ChoiceGroup({ group, en, change, remove }: {
  group: DraftGroup; en: boolean; change: (next: DraftGroup) => void; remove: () => void;
}) {
  const { choices, name, min, max } = group;
  const unavailable = min > choices.filter(choice => choice.available).length;
  function update(choice: Choice, updates: Partial<Choice>) {
    change({ ...group, choices: choices.map(item => item === choice ? { ...item, ...updates } : item) });
  }
  return <section className={styles.group}>
    <header>
      <strong>{name[en ? "en" : "ar"] || (en ? "New group" : "مجموعة جديدة")}</strong>
      <button type="button" onClick={remove}>{en ? "Remove group" : "إزالة المجموعة"}</button>
    </header>
    <div className={styles.fields}>
      <label>{en ? "Group name in English" : "اسم المجموعة بالإنجليزية"}
        <input dir="ltr" lang="en" value={name.en} onChange={e => change({ ...group, name: { ...name, en: e.target.value } })} />
      </label>
      <label>{en ? "Group name in Arabic" : "اسم المجموعة بالعربية"}
        <input dir="rtl" lang="ar" value={name.ar} onChange={e => change({ ...group, name: { ...name, ar: e.target.value } })} />
      </label>
      <label>{en ? "Minimum selections" : "الحد الأدنى للاختيارات"}
        <input type="number" min={0} max={max} value={min} onChange={e => change({ ...group, min: Number(e.target.value) })} />
      </label>
      <label>{en ? "Maximum selections" : "الحد الأقصى للاختيارات"}
        <input type="number" min={1} max={choices.length} value={max} onChange={e => change({ ...group, max: Number(e.target.value) })} />
      </label>
    </div>
    {(min < 0 || min > max || max < 1 || max > choices.length || unavailable) &&
      <p role="alert">{en ? "Check the limits and available choices. Use a minimum of 0 for optional extras." :
        "تحقق من الحدود والخيارات المتاحة. اجعل الحد الأدنى صفرًا للإضافات الاختيارية."}</p>}
    {choices.map((choice, index) => <div className={styles.fields} key={choice.id ?? index}>
      <label>{en ? "Choice name in English" : "اسم الخيار بالإنجليزية"}
        <input dir="ltr" lang="en" value={choice.name.en}
          onChange={e => update(choice, { name: { ...choice.name, en: e.target.value } })} />
      </label>
      <label>{en ? "Choice name in Arabic" : "اسم الخيار بالعربية"}
        <input dir="rtl" lang="ar" value={choice.name.ar}
          onChange={e => update(choice, { name: { ...choice.name, ar: e.target.value } })} />
      </label>
      <label>{en ? "Price adjustment" : "السعر الإضافي"}
        <input dir="ltr" inputMode="decimal" value={choice.delta} onChange={e => update(choice, { delta: e.target.value })} />
      </label>
      <label>{en ? "Availability" : "التوفر"}
        <select value={String(choice.available)} onChange={e => update(choice, { available: e.target.value === "true" })}>
          <option value="true">{en ? "Available" : "متاح"}</option>
          <option value="false">{en ? "Unavailable" : "غير متاح"}</option>
        </select>
      </label>
      {choices.length > 1 && <button type="button" onClick={() =>
        change({ ...group, choices: choices.filter(item => item !== choice) })}>{en ? "Remove choice" : "إزالة الخيار"}</button>}
    </div>)}
    <button type="button" disabled={choices.length >= 40} onClick={() => change({ ...group, choices: [...choices, newChoice()] })}>
      {en ? "Add choice" : "إضافة خيار"}
    </button>
  </section>;
}

export function MenuChoices({ groups, en, onChange }: {
  groups: DraftGroup[]; en: boolean; onChange: (groups: DraftGroup[]) => void;
}) {
  return <section className={styles.section}>
    <h3>{en ? "Product choices" : "خيارات الطبق"}</h3>
    {groups.map((group, index) => <ChoiceGroup key={group.id ?? index} group={group} en={en}
      remove={() => onChange(groups.filter(item => item !== group))}
      change={next => onChange(groups.map(item => item === group ? next : item))} />)}
    <button type="button" disabled={groups.length >= 20} onClick={() => onChange([...groups, {
      id: null, name: { en: "", ar: "" }, min: 0, max: 1, choices: [newChoice()],
    }])}>{en ? "Add choice group" : "إضافة مجموعة خيارات"}</button>
  </section>;
}

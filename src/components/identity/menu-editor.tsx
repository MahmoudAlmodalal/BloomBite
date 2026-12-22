import Image from "next/image";
import { useState } from "react";
import type { Dish } from "@/lib/catalog";
import { type Grant, type Session } from "./api";
import { useAction } from "./action";
import {
  publishWorkspaceMenu,
  readWorkspaceMenu,
  saveWorkspaceMenu,
  uploadWorkspaceMenuPhoto,
  workspaceMenuPhotoUrl,
} from "./menu-api";
import { MenuChoices, type DraftGroup } from "./menu-choices";
import styles from "./menu.module.css";

type Language = Session["language"];
export type DraftDish = Omit<Dish, "id"> & { id: string | null; visible: boolean; groups: DraftGroup[] };
type DraftSection = {
  id: string | null;
  name: Dish["name"];
  visible: boolean;
  archived: boolean;
  items: DraftDish[];
};
export type MenuDraft = { revision: number; sections: DraftSection[] };

function MenuPreview({ sections, language, label }: {
  sections: DraftSection[]; language: Language; label: string;
}) {
  return <section className={styles.preview} aria-label={label} lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
    {sections.filter(section => section.visible && !section.archived).map((section, index) =>
      <div key={section.id ?? index}>
        <h2>{section.name[language] || "—"}</h2>
        {section.items.filter(dish => dish.visible).map((dish, position) =>
          <article key={dish.id ?? position}>
            <header>
              <strong>{dish.name[language] || "—"}</strong>
              <bdi dir="ltr">{dish.price.amount} {dish.price.currency}</bdi>
            </header>
            <p>{dish.description[language] || "—"}</p>
            {dish.groups.map((group, index) => <div key={group.id ?? index}>
              <strong>{group.name[language]} · {group.min}–{group.max}</strong>
              {group.choices.map((choice, position) => <p key={choice.id ?? position}>
                {choice.name[language]} {choice.available ?
                  <bdi dir="ltr">+{choice.delta} {dish.price.currency}</bdi> :
                  (language === "en" ? "Unavailable" : "غير متاح")}
              </p>)}
            </div>)}
          </article>)}
      </div>)}
  </section>;
}

function Arrange<T extends { name: Dish["name"] }>({ items, index, language, onChange }: {
  items: T[]; index: number; language: Language; onChange: (next: T[]) => void;
}) {
  const name = items[index].name[language] || String(index + 1);
  function move(offset: number) {
    const next = [...items];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    onChange(next);
  }
  return <div className={styles.arrange}>
    <button type="button" disabled={!index} onClick={() => move(-1)}
      aria-label={language === "en" ? `Move ${name} up` : `نقل ${name} لأعلى`}>↑</button>
    <button type="button" disabled={index === items.length - 1} onClick={() => move(1)}
      aria-label={language === "en" ? `Move ${name} down` : `نقل ${name} لأسفل`}>↓</button>
  </div>;
}

function Visibility({ entry, language, change }: {
  entry: DraftDish | DraftSection; language: Language; change: () => void;
}) {
  const label = language === "en" ? (entry.visible ? "Hide" : "Show") : (entry.visible ? "إخفاء" : "إظهار");
  return <button type="button" onClick={change} aria-label={`${label} ${entry.name[language]}`}>{label}</button>;
}

function DishFields({ dish, en, update }: {
  dish: DraftDish; en: boolean; update: (next: DraftDish) => void;
}) {
  return <div className={styles.fields}>
    {(["en", "ar"] as const).map(lang =>
      <label key={lang}>{lang === "en" ? (en ? "Dish name in English" : "اسم الطبق بالإنجليزية") :
        (en ? "Dish name in Arabic" : "اسم الطبق بالعربية")}
        <input lang={lang} dir={lang === "en" ? "ltr" : "rtl"} value={dish.name[lang]}
          onChange={e => update({ ...dish, name: { ...dish.name, [lang]: e.target.value } })} />
      </label>)}
    {(["en", "ar"] as const).map(lang =>
      <label key={lang}>{lang === "en" ? (en ? "Dish description in English" : "وصف الطبق بالإنجليزية") :
        (en ? "Dish description in Arabic" : "وصف الطبق بالعربية")}
        <textarea rows={3} lang={lang} dir={lang === "en" ? "ltr" : "rtl"} value={dish.description[lang]}
          onChange={e => update({ ...dish, description: { ...dish.description, [lang]: e.target.value } })} />
      </label>)}
    <label>{en ? "Base price" : "السعر الأساسي"}
      <input dir="ltr" inputMode="decimal" placeholder="0.00" value={dish.price.amount}
        onChange={e => update({ ...dish, price: { ...dish.price, amount: e.target.value } })} />
    </label>
    <label>{en ? "Currency" : "العملة"}
      <input dir="ltr" maxLength={3} value={dish.price.currency}
        onChange={e => update({ ...dish, price: { ...dish.price, currency: e.target.value.toUpperCase() } })} />
    </label>
  </div>;
}

export function MenuEditor({ user, grant, onPublished }: {
  user: Session; grant: Grant; onPublished: (revision: number) => void;
}) {
  const en = user.language === "en";
  const { run, busy, feedback, reset, setNotice } = useAction(en, true);
  const [draft, setDraft] = useState<MenuDraft>();
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<Language | "edit">("edit");
  const [active, setActive] = useState<[number, number]>();
  const scope = { grant_id: grant.id };

  if (!draft) return <section>
    <button type="button" disabled={busy} onClick={() => run(async () => {
      setDraft(await readWorkspaceMenu(grant.id, user.id));
    })}>{en ? "Edit menu" : "تعديل القائمة"}</button>
    {feedback}
  </section>;

  function change(sections: DraftSection[]) {
    reset();
    setDirty(true);
    setDraft(current => current && { ...current, sections });
  }

  function edit(section: DraftSection, updates: Partial<DraftSection>) {
    change(draft!.sections.map(item => item === section ? { ...item, ...updates } : item));
  }

  function submit(current: MenuDraft, publish: boolean) {
    void run(async () => {
      const saved = publish ?
        await publishWorkspaceMenu({ ...scope, revision: current.revision }, user.id) :
        await saveWorkspaceMenu({ ...scope, revision: current.revision, sections: current.sections }, user.id);
      setDraft(saved);
      setDirty(false);
      if (publish) onPublished(saved.revision);
      setNotice(publish ? (en ? "Menu published." : "تم نشر القائمة.") :
        (en ? "Menu draft saved." : "تم حفظ مسودة القائمة."));
    }, publish ?
      (en ? "Check both translations and restaurant approval before publishing." : "تحقق من الترجمتين واعتماد المطعم قبل النشر.") :
      (en ? "Check the draft, currency and two-decimal prices." : "تحقق من المسودة والعملة والأسعار بمنزلتين عشريتين."));
  }

  return <fieldset disabled={busy} className={styles.editor}>
    <header>
      <h2>{en ? "Menu" : "القائمة"}</h2>
      <strong>{dirty ? (en ? "Unsaved changes" : "تغييرات غير محفوظة") :
        (en ? "Revision" : "الإصدار") + " " + draft.revision}</strong>
    </header>
    <nav aria-label={en ? "Menu views" : "عرض القائمة"}>
      <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>{en ? "Edit" : "تعديل"}</button>
      <button type="button" aria-pressed={mode === "en"} onClick={() => setMode("en")}>{en ? "Preview English" : "معاينة الإنجليزية"}</button>
      <button type="button" aria-pressed={mode === "ar"} onClick={() => setMode("ar")}>{en ? "Preview Arabic" : "معاينة العربية"}</button>
    </nav>
    {mode !== "edit" ?
      <MenuPreview label={en ? "Menu preview" : "معاينة القائمة"} sections={draft.sections} language={mode} /> :
      <>
        {draft.sections.map((section, index) => <section key={section.id ?? index} className={styles.section}>
          <header>
            <h3>{section.name[user.language] || (en ? "New section" : "قسم جديد")}</h3>
            {section.archived ? <strong>{en ? "Archived" : "مؤرشف"}</strong> :
              <Visibility entry={section} language={user.language} change={() => edit(section, { visible: !section.visible })} />}
            <button type="button" onClick={() => edit(section, { archived: !section.archived })}
              aria-label={(en ? (section.archived ? "Restore" : "Archive") :
                (section.archived ? "استعادة" : "أرشفة")) + " " + section.name[user.language]}>
              {en ? (section.archived ? "Restore" : "Archive") : (section.archived ? "استعادة" : "أرشفة")}
            </button>
            <Arrange items={draft.sections} index={index} language={user.language}
              onChange={next => { setActive(undefined); change(next); }} />
          </header>
          <div className={styles.fields}>
            {(["en", "ar"] as const).map(lang =>
              <label key={lang}>{lang === "en" ? (en ? "Section name in English" : "اسم القسم بالإنجليزية") :
                (en ? "Section name in Arabic" : "اسم القسم بالعربية")}
                <input lang={lang} dir={lang === "en" ? "ltr" : "rtl"} value={section.name[lang]}
                  onChange={e => edit(section, { name: { ...section.name, [lang]: e.target.value } })} />
              </label>)}
          </div>
          {section.items.map((dish, position) => {
            const expanded = active?.[0] === index && active[1] === position;
            const update = (next: DraftDish) => edit(section, { items: section.items.map(item => item === dish ? next : item) });
            return <div key={dish.id ?? position}>
              <div className={styles.row}>
                <button type="button" className={styles.dish} aria-expanded={expanded}
                  onClick={() => setActive(expanded ? undefined : [index, position])}>
                  <span>{dish.name[user.language] || (en ? "Unnamed dish" : "طبق بلا اسم")}</span>
                  <bdi dir="ltr">{dish.price.amount} {dish.price.currency}</bdi>
                </button>
                <Visibility entry={dish} language={user.language} change={() => update({ ...dish, visible: !dish.visible })} />
                <Arrange items={section.items} index={position} language={user.language}
                  onChange={items => { setActive(undefined); edit(section, { items }); }} />
              </div>
              {expanded && <DishFields dish={dish} en={en} update={update} />}
              {expanded && <MenuChoices groups={dish.groups} en={en} onChange={groups => update({ ...dish, groups })} />}
              {expanded && <>
                {dish.id && dish.image_url && <Image unoptimized width={144} height={108}
                  style={{ objectFit: "cover", borderRadius: 12 }}
                  alt={en ? "Draft photo" : "صورة المسودة"}
                  src={workspaceMenuPhotoUrl(grant.id, dish.id)}
                  key={dish.image_url} />}
                <label>{en ? "Dish photo" : "صورة الطبق"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!dish.id || dirty}
                    onChange={event => {
                      const photo = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (!photo || !dish.id) return;
                      const itemId = dish.id;
                      void run(async () => {
                        setDraft(await uploadWorkspaceMenuPhoto({
                          grant_id: grant.id,
                          revision: draft.revision,
                          item_id: itemId,
                          photo,
                        }, user.id));
                        setNotice(en ? "Photo saved privately." : "حُفظت الصورة في المسودة.");
                      });
                    }} />
                </label>
                <small>{dirty || !dish.id
                  ? (en ? "Save the draft before uploading a photo." : "احفظ المسودة قبل تحميل صورة.")
                  : (en ? "JPEG, PNG or WebP up to 5 MB." : "JPEG أو PNG أو WebP حتى ٥ ميغابايت.")}</small>
              </>}
            </div>;
          })}
          <button type="button" onClick={() => {
            edit(section, { items: [...section.items, {
              id: null, name: { en: "", ar: "" }, description: { en: "", ar: "" },
              price: { amount: "", currency: section.items[0]?.price.currency ?? "ILS" },
              visible: true, groups: [], image_url: null,
            }] });
            setActive([index, section.items.length]);
          }}>{en ? "Add dish" : "إضافة طبق"}</button>
        </section>)}
        <button type="button" onClick={() => {
          change([...draft.sections, { id: null, name: { en: "", ar: "" }, archived: false, visible: true, items: [] }]);
          setActive(undefined);
        }}>{en ? "Add section" : "إضافة قسم"}</button>
      </>}
    <p>{en ? "Saved drafts stay private until you publish the whole menu." : "تبقى المسودة المحفوظة خاصة حتى تنشر القائمة كاملة."}</p>
    <nav>
      <button type="button" disabled={!dirty} onClick={() => submit(draft, false)}>{en ? "Save menu draft" : "حفظ مسودة القائمة"}</button>
      <button type="button" className={styles.publish} disabled={dirty} onClick={() => submit(draft, true)}>{en ? "Publish menu" : "نشر القائمة"}</button>
    </nav>
    {feedback}
  </fieldset>;
}

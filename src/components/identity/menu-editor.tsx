"use client";

import { useState } from "react";
import type { Dish } from "@/lib/catalog";
import { api, type Grant, type Session } from "./api";
import { useAction } from "./action";
import styles from "./menu.module.css";

type Language = Session["language"];
export type DraftDish = Dish & { visible: boolean };
type DraftSection = {
  id: string;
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
    {sections.filter(section => section.visible && !section.archived).map(section =>
      <div key={section.id}>
        <h2>{section.name[language] || "—"}</h2>
        {section.items.filter(dish => dish.visible).map(dish =>
          <article key={dish.id}>
            <header>
              <strong>{dish.name[language] || "—"}</strong>
              <bdi dir="ltr">{dish.price.amount} {dish.price.currency}</bdi>
            </header>
            <p>{dish.description[language] || "—"}</p>
          </article>)}
      </div>)}
  </section>;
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

export function MenuEditor({ user, grant }: { user: Session; grant: Grant }) {
  const en = user.language === "en";
  const { run, busy, feedback, reset, setNotice } = useAction(en, true);
  const [draft, setDraft] = useState<MenuDraft>();
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<Language | "edit">("edit");
  const [active, setActive] = useState<string>();
  const scope = { grant_id: grant.id };

  if (!draft) return <section>
    <button type="button" disabled={busy} onClick={() => run(async () => {
      setDraft(await api<MenuDraft>(`workspace/menu?grant_id=${grant.id}`, undefined, user.id));
    })}>{en ? "Edit menu" : "تعديل القائمة"}</button>
    {feedback}
  </section>;

  function change(sections: DraftSection[]) {
    reset();
    setDirty(true);
    setDraft(current => current && { ...current, sections });
  }

  function submit(current: MenuDraft, publish: boolean) {
    void run(async () => {
      const saved = publish ?
        await api<MenuDraft>("workspace/menu/publish", { ...scope, revision: current.revision }, user.id) :
        await api<MenuDraft>("workspace/menu", { ...scope, ...current }, user.id);
      setDraft(saved);
      setDirty(false);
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
      draft.sections.map(section => <section key={section.id} className={styles.section}>
        <h3>{section.name[user.language]}</h3>
        {section.items.map(dish => <div key={dish.id}>
          <button type="button" className={styles.dish} aria-expanded={active === dish.id}
            onClick={() => setActive(active === dish.id ? undefined : dish.id)}>
            <span>{dish.name[user.language] || (en ? "Unnamed dish" : "طبق بلا اسم")}</span>
            <bdi dir="ltr">{dish.price.amount} {dish.price.currency}</bdi>
          </button>
          {active === dish.id && <DishFields dish={dish} en={en} update={next =>
            change(draft.sections.map(s => s !== section ? s :
              { ...s, items: s.items.map(item => item === dish ? next : item) }))} />}
        </div>)}
      </section>)}
    <p>{en ? "Saved drafts stay private until you publish the whole menu." : "تبقى المسودة المحفوظة خاصة حتى تنشر القائمة كاملة."}</p>
    <nav>
      <button type="button" disabled={!dirty} onClick={() => submit(draft, false)}>{en ? "Save menu draft" : "حفظ مسودة القائمة"}</button>
      <button type="button" className={styles.publish} disabled={dirty} onClick={() => submit(draft, true)}>{en ? "Publish menu" : "نشر القائمة"}</button>
    </nav>
    {feedback}
  </fieldset>;
}

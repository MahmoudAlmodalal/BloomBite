"use client";

import { useAction } from "./action";
import { api, type Grant, type Session } from "./api";
import { useWorkspaceData } from "./restaurant";
import styles from "./restaurant.module.css";

type Props = { user: Session; grant: Grant };
type Stock = { items: { id: string; name: { ar: string; en: string }; in_stock: boolean }[] };

export function Operations({ user, grant }: Props) {
  const en = user.language === "en";
  const { data, setData, placeholder } = useWorkspaceData<Stock>("stock", { user, grant });
  const { run, busy, feedback } = useAction(en, true);
  if (!data) return placeholder;

  return <section className={styles.workspace} data-restaurant="">
    <fieldset disabled={busy}>
      <h2>{en ? "Kitchen stock" : "مخزون المطبخ"}</h2>
      {data.items.length === 0 ? <p>{en ? "No published dishes." : "لا توجد أطباق منشورة."}</p> :
        <ul>
          {data.items.map(item => <li key={item.id} className={styles.member}>
            <div>
              <strong>{item.name[user.language]}</strong>
              <p>{item.in_stock ? (en ? "In stock" : "متوفر") : (en ? "Sold out" : "نفدت الكمية")}</p>
            </div>
            <button type="button" onClick={() => run(async () => {
              setData(await api<Stock>("workspace/stock", {
                grant_id: grant.id, item_id: item.id, in_stock: !item.in_stock,
              }, user.id));
            })}>
              {item.in_stock ? (en ? "Mark sold out" : "تحديد كنافد") : (en ? "Restore stock" : "إعادة التوفير")}
            </button>
          </li>)}
        </ul>}
      {feedback}
    </fieldset>
  </section>;
}

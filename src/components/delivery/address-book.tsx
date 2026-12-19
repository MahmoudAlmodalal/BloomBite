"use client";

import { useState } from "react";
import { api, RequestError } from "@/components/identity/api";
import { useDestination, type Destination, type SavedAddress } from "./destination";
import { DestinationForm, DestinationPicker } from "./destination-picker";
import styles from "./address-book.module.css";
import identity from "@/components/identity/identity.module.css";

export function AddressBook({ en }: { en: boolean }) {
  const { loading, userId, error, refresh } = useDestination();
  if (loading) return <p>{en ? "Checking addresses…" : "جارٍ التحقق من العناوين…"}</p>;
  if (error) return <section>
    <p role="alert">{en ? "Unable to load addresses." : "تعذّر تحميل العناوين."}</p>
    <button type="button" onClick={refresh}>{en ? "Retry" : "حاول مجددًا"}</button>
  </section>;
  return userId ? <SavedAddresses key={userId} en={en} userId={userId} /> : <DestinationPicker en={en} />;
}

function SavedAddresses({ en, userId }: { en: boolean; userId: number }) {
  const { addresses, selection, select, refresh } = useDestination();
  const [editing, setEditing] = useState<SavedAddress | "new">();
  const [removing, setRemoving] = useState<number>();
  const [draft, setDraft] = useState<Destination>();
  const [confirmed, setConfirmed] = useState<Destination>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function change(data: object) {
    setBusy(true);
    setMessage("");
    try {
      await api("account/addresses", data, userId);
      await refresh();
    } catch (failure) {
      if (failure instanceof RequestError) {
        if ([401, 403, 404].includes(failure.status) || failure.message === "address_changed") return refresh();
        if (failure.message === "unconfirmed_destination") {
          setMessage(en ? "Confirmation expired. Review the point again." : "انتهت صلاحية التأكيد. راجع الموقع مجددًا.");
          return;
        }
      }
      setMessage(en ? "Could not save. Try again." : "تعذّر الحفظ. حاول مجددًا.");
    } finally {
      setBusy(false);
    }
  }

  if (editing) return <section>
    {confirmed ? <form onSubmit={event => {
      event.preventDefault();
      const target = editing === "new" ? { action: "create" } :
        { action: "update", id: editing.id, revision: editing.revision };
      if (name.trim() && !busy) void change({ ...target, name, destination: confirmed });
    }}>
      <strong dir="auto">{confirmed.address}</strong>
      <label>{en ? "Address name" : "اسم العنوان"}
        <input required autoComplete="off" dir="auto" value={name} maxLength={80} onChange={event => setName(event.target.value)} />
      </label>
      {message && <p role="alert">{message}</p>}
      <button type="submit" disabled={busy || !name.trim()}>{en ? "Save address" : "حفظ العنوان"}</button>
      <button type="button" disabled={busy} onClick={() => {
        setDraft(confirmed);
        setConfirmed(undefined);
        setMessage("");
      }}>{en ? "Edit destination" : "تعديل الوجهة"}</button>
    </form> : <DestinationForm en={en} initial={draft ?? (editing === "new" ? undefined : editing)} onConfirm={setConfirmed} />}
    <button type="button" disabled={busy} onClick={() => {
      setEditing(undefined);
      setDraft(undefined);
      setConfirmed(undefined);
      setName("");
      setMessage("");
    }}>{en ? "Cancel" : "إلغاء"}</button>
  </section>;

  return <section>
    {message && <p role="alert">{message}</p>}
    {!addresses.length && <p>{en ? "No saved addresses yet." : "لا توجد عناوين محفوظة بعد."}</p>}
    {addresses.map(row => {
      const selected = selection && "id" in selection && selection.id === row.id;
      const reference = { id: row.id, revision: row.revision };
      return <article className={styles.entry} data-selected={selected} key={row.id} aria-label={row.name}>
        <header>
          <h2 dir="auto">{row.name}</h2>
          {row.is_default && <span>{en ? "Default" : "افتراضي"}</span>}
          {selected && <span>{en ? "Selected" : "محدد"}</span>}
        </header>
        <p dir="auto">{row.address}</p>
        {row.instructions && <p dir="auto">{row.instructions}</p>}
        <div className={styles.actions}>
          {removing === row.id ? <>
            <button type="button" disabled={busy} onClick={() => change({ action: "remove", ...reference })}>
              {en ? "Confirm removal" : "تأكيد الحذف"}
            </button>
            <button type="button" disabled={busy} onClick={() => setRemoving(undefined)}>{en ? "Cancel" : "إلغاء"}</button>
          </> : <>
            {!selected && <button type="button" disabled={busy} onClick={() => select(row)}>
              {en ? "Use address" : "استخدام العنوان"}
            </button>}
            {!row.is_default && <button type="button" disabled={busy} onClick={() => change({ action: "default", ...reference })}>
              {en ? "Make default" : "تعيين كافتراضي"}
            </button>}
            <button type="button" className={identity.link} disabled={busy} onClick={() => {
              setEditing(row);
              setName(row.name);
              setRemoving(undefined);
              setMessage("");
            }}>{en ? "Edit" : "تعديل"}</button>
            <button type="button" className={identity.link + " " + styles.remove} disabled={busy} onClick={() => setRemoving(row.id)}>
              {en ? "Remove" : "حذف"}
            </button>
          </>}
        </div>
      </article>;
    })}
    <button type="button" disabled={busy} onClick={() => {
      setRemoving(undefined);
      setMessage("");
      setEditing("new");
    }}>{en ? "Add address" : "إضافة عنوان"}</button>
  </section>;
}

"use client";

import { useEffect, useState } from "react";
import { api, removePaymentMethod } from "@/components/identity/api";

type Method = { id: string; masked_reference: string };
type Methods = { supported: boolean; methods: Method[] };

function useMethods(userId?: number) {
  const [methods, setMethods] = useState<Method[]>();
  useEffect(() => {
    let active = true;
    api<Methods>("account/payment-methods", undefined, userId)
      .then(data => {
        if (active && data.supported) setMethods(data.methods);
      })
      .catch(() => { /* Saving is optional. Keep hosted checkout available. */ });
    return () => { active = false; };
  }, [userId]);
  return { methods, setMethods };
}

export function SavedPaymentMethods({ en, userId }: { en: boolean; userId: number }) {
  const { methods, setMethods } = useMethods(userId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!methods) return null;

  async function remove(id: string) {
    setBusy(true);
    setFailed(false);
    try {
      await removePaymentMethod(id, userId);
      setMethods(current => current?.filter(method => method.id !== id));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{en ? "Saved payment methods" : "طرق الدفع المحفوظة"}</h2>
      {!methods.length && <p>{en ? "No saved payment methods" : "لا توجد طرق دفع محفوظة"}</p>}
      {methods.map(method => (
        <button key={method.id} type="button" disabled={busy} onClick={() => void remove(method.id)}>
          {en ? "Remove" : "حذف"} <bdi dir="ltr">{method.masked_reference}</bdi>
        </button>
      ))}
      {failed && <p role="alert">{en ? "Could not remove this method. Refresh and try again." : "تعذّر الحذف. حدّث الصفحة وحاول مجددًا."}</p>}
    </section>
  );
}

export type CollectionOptions = { save_method?: boolean; saved_method_id?: string };

export function CollectionChoices({ en, value, onChange }: {
  en: boolean;
  value: CollectionOptions;
  onChange: (choice: CollectionOptions) => void;
}) {
  const { methods } = useMethods();
  if (!methods) return null;
  return (
    <>
      {methods.map(method => (
        <label key={method.id}>
          <input type="checkbox" checked={value.saved_method_id === method.id}
            onChange={event => onChange(event.target.checked ? { saved_method_id: method.id } : {})} />
          {" "}{en ? "Use" : "استخدام"} <bdi dir="ltr">{method.masked_reference}</bdi>
        </label>
      ))}
      <label>
        <input type="checkbox" checked={Boolean(value.save_method)}
          onChange={event => onChange(event.target.checked ? { save_method: true } : {})} />
        {" "}{en ? "Save this payment method" : "حفظ طريقة الدفع هذه"}
      </label>
    </>
  );
}

"use client";

import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { api, RequestError } from "@/components/identity/api";
import { useDestination, type Destination, type Entry, type Point } from "./destination";
import { PinGrid, validPoint } from "./pin-grid";
import { LocationAssistance } from "./location-assistance";

const empty: Entry = { address: "", instructions: "", latitude: "", longitude: "" };

// A provider can supply a map with the same point and correction callbacks.
export const DeliveryMap = createContext<(props: ComponentProps<typeof PinGrid>) => ReactNode>(
  props => <PinGrid {...props} />,
);

function Summary({ entry }: { entry: Entry }) {
  return <>
    <strong dir="auto">{entry.address}</strong>
    {entry.instructions && <p dir="auto">{entry.instructions}</p>}
    <p dir="ltr">{entry.latitude}, {entry.longitude}</p>
  </>;
}

export function DestinationPicker({ en }: { en: boolean }) {
  const { selection, select } = useDestination();
  const [initial, setInitial] = useState<Entry>();
  if (!selection) return <DestinationForm en={en} initial={initial} onConfirm={select} />;
  return <section>
    <p role="status">{en ? "Destination confirmed" : "تم تأكيد الوجهة"}</p>
    <Summary entry={selection} />
    <button type="button" onClick={() => {
      setInitial(selection);
      select(null);
    }}>{en ? "Edit destination" : "تعديل الوجهة"}</button>
  </section>;
}

export function DestinationForm({ en, initial = empty, onConfirm }: {
  en: boolean; initial?: Entry; onConfirm: (destination: Destination) => void;
}) {
  const [draft, setDraft] = useState<Entry>({
    address: initial.address, instructions: initial.instructions,
    latitude: initial.latitude, longitude: initial.longitude,
  });
  const [anchor, setAnchor] = useState<Point>();
  const renderMap = useContext(DeliveryMap);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const coordinates = en ? "Enter latitude from −90 to 90 and longitude from −180 to 180, with up to six decimal places." :
    "أدخل خط العرض من ‎−٩٠ إلى ٩٠ وخط الطول من ‎−١٨٠ إلى ١٨٠، بحد أقصى ست منازل عشرية.";

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const { destination } = await api<{ destination: Destination }>("delivery/confirm", draft);
      if (!destination?.confirmation || !validPoint(destination)) throw new Error();
      if (active.current) onConfirm(destination);
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 400) {
        setReview(false);
        setError(failure.message === "unroutable_point" ?
          (en ? "Move the pin closer to an accessible road or entrance." : "حرّك الدبوس بالقرب من طريق أو مدخل يمكن الوصول إليه.") :
          failure.message === "invalid_coordinates" ? coordinates :
          en ? "Check the address and directions." : "تحقق من العنوان وتعليمات الوصول.");
      } else setError(en ? "Confirmation is temporarily unavailable." : "تأكيد الوجهة غير متاح مؤقتًا.");
    } finally {
      setBusy(false);
    }
  }

  return <form method="post" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    if (busy) return;
    if (review) return void confirm();
    if (!draft.address.trim()) return setError(en ? "Enter a street address." : "أدخل عنوان الشارع.");
    if (!validPoint(draft)) return setError(coordinates);
    setError("");
    setReview(true);
  }}>
    <fieldset disabled={busy}>
      {review ? <>
        <Summary entry={draft} />
        {error && <p role="alert">{error}</p>}
        <button type="submit">{error ? (en ? "Retry" : "حاول مجددًا") : (en ? "Confirm destination" : "تأكيد الوجهة")}</button>
        <button type="button" onClick={() => { setError(""); setReview(false); }}>{en ? "Edit destination" : "تعديل الوجهة"}</button>
      </> : <>
        <p>{en ? "Find a place or enter your address and pin coordinates, then review the destination." :
          "ابحث عن مكان أو أدخل عنوانك وإحداثيات الموقع، ثم راجع الوجهة."}</p>
        <LocationAssistance en={en} onPoint={point => {
          setAnchor(undefined);
          setError("");
          setDraft(current => ({ ...current, ...point, address: point.address ?? current.address }));
        }} />
        <label>{en ? "Street address" : "عنوان الشارع"}
          <input required dir="auto" maxLength={250} value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })} />
        </label>
        <label>{en ? "Entrance directions" : "تعليمات الوصول إلى المدخل"}
          <textarea dir="auto" maxLength={500} rows={2} value={draft.instructions} onChange={e => setDraft({ ...draft, instructions: e.target.value })} />
        </label>
        <label>{en ? "Latitude" : "خط العرض"}
          <input required dir="ltr" value={draft.latitude} onChange={e => { setAnchor(undefined); setDraft({ ...draft, latitude: e.target.value }); }} />
        </label>
        <label>{en ? "Longitude" : "خط الطول"}
          <input required dir="ltr" value={draft.longitude} onChange={e => { setAnchor(undefined); setDraft({ ...draft, longitude: e.target.value }); }} />
        </label>
        {validPoint(draft) && renderMap({
          en, origin: anchor ?? draft, point: draft,
          onMove: point => {
            setAnchor(anchor ?? draft);
            setDraft({ ...draft, ...point });
          },
        })}
        {error && <p role="alert">{error}</p>}
        <button type="submit">{en ? "Review destination" : "مراجعة الوجهة"}</button>
      </>}
    </fieldset>
  </form>;
}

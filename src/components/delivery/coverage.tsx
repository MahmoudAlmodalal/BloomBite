"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, RequestError } from "@/components/identity/api";
import { useDestination, type Destination, type SavedAddress } from "./destination";
import styles from "./coverage.module.css";

type Props = { restaurantId: string; en: boolean; root: string };
type Decision = { eligible: false } | {
  eligible: true; mode: "platform" | "merchant"; fee: string; minimum_subtotal: string; currency: string;
};

type Choice = Destination | SavedAddress;

async function check(restaurantId: string, selection: Choice, userId?: number) {
  const result = "id" in selection ?
    await api<Decision>("account/coverage", {
      restaurant_id: restaurantId, address_id: selection.id, revision: selection.revision,
    }, userId) :
    await api<Decision>("delivery/coverage", { restaurant_id: restaurantId, destination: selection });
  if (result.eligible === false) return result;
  const amount = (value: string) => typeof value === "string" && /^\d+\.\d{2}$/.test(value);
  if (result.eligible !== true || !["platform", "merchant"].includes(result.mode)
    || !amount(result.fee) || !amount(result.minimum_subtotal) || !/^[A-Z]{3}$/.test(result.currency)) {
    throw new Error("Invalid coverage response");
  }
  return result;
}

function Terms({ en, root, restaurantId, selection, recheck }: Props & { selection: Choice; recheck: () => void }) {
  const { userId, refresh, rejectSession, forgetAddress } = useDestination();
  const [decision, setDecision] = useState<Decision | "error" | "stale" | "unroutable">();
  useEffect(() => {
    let active = true;
    check(restaurantId, selection, userId)
      .then(result => { if (active) setDecision(result); })
      .catch(failure => {
        if (!active) return;
        if ("id" in selection && failure instanceof RequestError) {
          if ([401, 403].includes(failure.status)) return rejectSession(root);
          if (failure.status === 404 && failure.message === "address_not_found") return forgetAddress(selection.id);
        }
        if (failure instanceof RequestError && failure.status === 400 && failure.message === "unroutable_point") {
          return setDecision("unroutable");
        }
        const stale = failure instanceof RequestError && [400, 404, 409].includes(failure.status);
        setDecision(stale ? "stale" : "error");
      });
    return () => { active = false; };
  }, [restaurantId, selection, userId, rejectSession, forgetAddress, root]);

  if (!decision) return <span>{en ? "Checking delivery…" : "جارٍ التحقق من التوصيل…"}</span>;
  if (decision === "unroutable") return <span>{en ?
    "Move the pin closer to an accessible road and confirm the address again." :
    "حرّك الدبوس بالقرب من طريق يمكن الوصول إليه ثم أكّد العنوان مجددًا."}</span>;
  if (decision === "error") return <>
    <span>{en ? "Delivery check unavailable" : "تعذر التحقق من التوصيل"}</span>
    <button type="button" onClick={recheck}>{en ? "Retry" : "حاول مجددًا"}</button>
  </>;
  if (decision === "stale") return "id" in selection ? <>
    <span>{en ? "Check your saved address again." : "أعد التحقق من عنوانك المحفوظ."}</span>
    <button type="button" onClick={refresh}>{en ? "Refresh addresses" : "تحديث العناوين"}</button>
  </> : <span>{en ? "Edit your address and confirm the pin again." : "عدّل عنوانك وأكد الموقع مجددًا."}</span>;
  if (!decision.eligible) return <>
    <strong>{en ? "Outside delivery area" : "خارج نطاق التوصيل"}</strong>
    <Link href={root || "/"}>{en ? "Choose another restaurant" : "اختر مطعمًا آخر"}</Link>
    <button type="button" onClick={recheck}>{en ? "Refresh coverage" : "تحديث التغطية"}</button>
  </>;
  return <>
    <strong>{decision.mode === "platform" ? (en ? "Platform delivery" : "التوصيل عبر المنصة") :
      (en ? "Merchant delivery" : "التوصيل عبر المطعم")}</strong>
    <span>{en ? "Delivery fee" : "رسوم التوصيل"} <bdi dir="ltr">{decision.fee} {decision.currency}</bdi></span>
    <span>{en ? "Minimum order" : "الحد الأدنى للطلب"} <bdi dir="ltr">{decision.minimum_subtotal} {decision.currency}</bdi></span>
    <button type="button" onClick={recheck}>{en ? "Refresh coverage" : "تحديث التغطية"}</button>
  </>;
}

export function AddressSelector({ en, className }: { en: boolean; className?: string }) {
  const { selection, userId, addresses, select, loading, error } = useDestination();
  if (loading || error || !userId || !addresses.length) return null;
  const saved = selection && "id" in selection ? selection : null;
  return <label className={className}>
    {en ? "Deliver to" : "التوصيل إلى"}
    <select value={saved?.id ?? ""} onChange={event => {
      const selected = addresses.find(row => String(row.id) === event.target.value);
      if (selected) select(selected);
    }}>
      {!saved && <option value="" disabled>{en ? "Select address" : "اختر عنوانًا"}</option>}
      {addresses.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  </label>;
}

export function Coverage(props: Props) {
  const { selection, userId, loading, error, refresh } = useDestination();
  const [attempt, setAttempt] = useState(0);
  const { en, root, restaurantId } = props;
  // Remount the decision on every handoff so old terms disappear before the next request.
  const key = selection && "id" in selection ? [userId, selection.id, selection.revision].join("/") : selection?.confirmation;
  return <section className={styles.panel} aria-label={en ? "Delivery coverage" : "نطاق التوصيل"}>
    <AddressSelector en={en} />
    <div aria-live="polite">
      {loading ? <span>{en ? "Checking delivery…" : "جارٍ التحقق من التوصيل…"}</span> :
        error ? <>
          <span>{en ? "Unable to load addresses" : "تعذر تحميل العناوين"}</span>
          <button type="button" onClick={refresh}>{en ? "Retry" : "حاول مجددًا"}</button>
        </> :
          selection ? <Terms key={[restaurantId, key, attempt].join("/")} {...props} selection={selection}
            recheck={() => setAttempt(value => value + 1)} /> :
            <span>{en ? "Choose a destination to check delivery." : "اختر الوجهة للتحقق من التوصيل."}</span>}
    </div>
    <Link href={root + "/account/addresses"}>{en ? "Change address" : "تغيير العنوان"}</Link>
  </section>;
}

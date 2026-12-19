"use client";

import { useEffect, useState } from "react";
import { api, replaceSession, RequestError, type Grant, type Session } from "./api";
import styles from "./kitchen-queue.module.css";

type Driver = { id: number; label: string };
type Offer = { id: string; driver_id: number; label: string; expires_at: string };
type Queue = { trips: Trip[]; drivers?: Driver[] };

type Trip = {
  assignment?: string;
  offers?: Offer[];
  id: string;
  reference: string;
  order_status: "accepted" | "preparing" | "ready";
  prep_time_minutes: number | null;
};

const stages = {
  accepted: ["Accepted", "مقبول"],
  preparing: ["Preparing", "قيد التحضير"],
  ready: ["Ready for pickup", "جاهز للاستلام"],
};

export function DispatchQueue({ user, grant }: { user: Session; grant: Grant }) {
  const en = user.language === "en";
  const [queue, setQueue] = useState<Queue | "error">();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    let timer: number;
    async function refresh() {
      try {
        const result = await api<Queue>(
          `workspace/dispatch?grant_id=${grant.id}`, undefined, user.id,
        );
        if (!current) return;
        setQueue(result);
      } catch (error) {
        if (!current) return;
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          setQueue(undefined);
          if (error.message !== "dispatch_disabled") replaceSession("/sign-in");
          return;
        }
        setQueue("error");
      }
      timer = window.setTimeout(refresh, 15_000);
    }
    void refresh();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [user.id, grant.id, revision]);

  async function change(trip: Trip, action: string, offer_id?: string, driver_id?: number) {
    setSaving(true);
    setFailed(false);
    try {
      await api("workspace/dispatch", { grant_id: grant.id, trip_id: trip.id, action, offer_id, driver_id }, user.id);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
      setRevision(value => value + 1);
    }
  }

  if (!queue) return null;
  const title = en ? "Merchant dispatch" : "إدارة توصيل المطعم";
  return (
    <section className={styles.queue} aria-label={title}>
      <div className={styles.header}>
        <h2>{title}</h2>
        <button type="button" onClick={() => setRevision(value => value + 1)}>
          {en ? "Refresh dispatch" : "تحديث قائمة التوصيل"}
        </button>
      </div>
      {failed && <p role="alert">{en ? "Could not update dispatch. Check the trip and driver." : "تعذر التحديث. تحقق من الرحلة والسائق."}</p>}
      {queue === "error" ? (
        <p role="alert">{en ? "Could not load trips. Try again." : "تعذّر تحميل الرحلات. حاول مجددًا."}</p>
      ) : <>
        <h3>{en ? "Trips before pickup" : "الرحلات قبل الاستلام"} ({queue.trips.length})</h3>
        {queue.trips.length === 0 && <p>{en ? "No trips waiting for a driver." : "لا توجد رحلات بانتظار سائق."}</p>}
        <ul className={styles.list} aria-live="polite">
          {queue.trips.map(trip => {
            const drivers = queue.drivers?.filter(driver =>
              !trip.offers?.some(offer => offer.driver_id === driver.id),
            );
            return (
              <li key={trip.id} className={styles.order}>
                <div className={styles.orderHeader}>
                  <strong dir="ltr" className={styles.ref}>{trip.reference}</strong>
                  {trip.order_status !== "ready" && trip.prep_time_minutes && (
                    <span className={styles.meta}>
                      {en ? `Prep time · ${trip.prep_time_minutes} min` : `مدة التحضير · ${trip.prep_time_minutes} دقيقة`}
                    </span>
                  )}
                  <span className={`${styles.badge} ${trip.order_status === "ready" ? styles.badgeReady : ""}`}>
                    {stages[trip.order_status][en ? 0 : 1]}
                  </span>
                </div>
                {trip.offers?.map(offer => (
                  <div className={styles.orderHeader} key={offer.id}>
                    <bdi>{offer.label}</bdi>
                    {trip.assignment ? (
                      <strong>{en ? "Assigned" : "تم التعيين"}</strong>
                    ) : (
                      <span>{en ? "Offered until" : "العرض حتى"} {new Date(offer.expires_at).toLocaleTimeString(user.language)}</span>
                    )}
                    <button type="button" disabled={saving}
                      onClick={() => change(trip, trip.assignment ? "release" : "withdraw", offer.id)}>
                      {trip.assignment ? (en ? "Release" : "إلغاء التعيين") : (en ? "Withdraw" : "سحب العرض")}
                    </button>
                  </div>
                ))}
                {drivers?.length ? (
                  <form key={trip.assignment ?? "offer"} className={styles.actionGroup} onSubmit={event => {
                    event.preventDefault();
                    const id = Number(new FormData(event.currentTarget).get("driver"));
                    void change(trip, trip.assignment ? "reassign" : "offer", trip.assignment, id);
                  }}>
                    <label>
                      {en ? "Driver" : "السائق"}{" "}
                      <select name="driver" required disabled={saving} defaultValue="">
                        <option value="">—</option>
                        {drivers.map(driver => <option key={driver.id} value={driver.id}>{driver.label}</option>)}
                      </select>
                    </label>
                    <button type="submit" disabled={saving}>
                      {trip.assignment ? (en ? "Release and offer" : "إلغاء التعيين وإرسال عرض") : (en ? "Offer trip" : "عرض الرحلة")}
                    </button>
                  </form>
                ) : !trip.offers && <span>{en ? "No available drivers" : "لا يوجد سائقون متاحون"}</span>}
              </li>
            );
          })}
        </ul>
      </>}
    </section>
  );
}

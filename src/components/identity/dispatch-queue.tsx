"use client";

import { useEffect, useState } from "react";
import { api, replaceSession, RequestError, type Grant, type Session } from "./api";
import styles from "./kitchen-queue.module.css";

type Trip = {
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
  const [trips, setTrips] = useState<Trip[] | "error">();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    let timer: number;
    async function refresh() {
      try {
        const result = await api<{ trips: Trip[] }>(
          `workspace/dispatch?grant_id=${grant.id}`, undefined, user.id,
        );
        if (!current) return;
        setTrips(result.trips);
      } catch (error) {
        if (!current) return;
        if (error instanceof RequestError && (error.status === 401 || error.status === 403)) {
          setTrips(undefined);
          if (error.message !== "dispatch_disabled") replaceSession("/sign-in");
          return;
        }
        setTrips("error");
      }
      timer = window.setTimeout(refresh, 15_000);
    }
    void refresh();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [user.id, grant.id, revision]);

  if (!trips) return null;
  const title = en ? "Merchant dispatch" : "إدارة توصيل المطعم";
  return (
    <section className={styles.queue} aria-label={title}>
      <div className={styles.header}>
        <h2>{title}</h2>
        <button type="button" onClick={() => setRevision(value => value + 1)}>
          {en ? "Refresh dispatch" : "تحديث قائمة التوصيل"}
        </button>
      </div>
      {trips === "error" ? (
        <p role="alert">{en ? "Could not load trips. Try again." : "تعذّر تحميل الرحلات. حاول مجددًا."}</p>
      ) : <>
        <h3>{en ? "Unassigned trips" : "رحلات بانتظار تعيين سائق"} ({trips.length})</h3>
        {trips.length === 0 && <p>{en ? "No trips waiting for a driver." : "لا توجد رحلات بانتظار سائق."}</p>}
        <ul className={styles.list} aria-live="polite">
          {trips.map(trip => (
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
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}

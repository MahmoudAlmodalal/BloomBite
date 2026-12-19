import { useEffect, useState } from "react";
import Link from "next/link";
import { Coverage } from "@/components/delivery/coverage";
import { useDestination } from "@/components/delivery/destination";
import { api, appRoot } from "@/components/identity/api";
import type { Restaurant } from "@/lib/catalog";
import styles from "./checkout.module.css";

type Places = { items: Pick<Restaurant, "id" | "name">[] };

// Preview cart lines have no restaurant identity. Only check a restaurant
// explicitly chosen by the customer, independently of the demo total.
export function CheckoutDelivery({ locale, theme }: { locale: "ar" | "en"; theme: "dark" | "light" }) {
  const en = locale === "en";
  const root = appRoot(locale, theme);
  const { selection, addresses, select } = useDestination();
  const [restaurant, choose] = useState("");
  const [catalog, setCatalog] = useState<Places | "failed">();
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let active = true;
    api<Places>("delivery/restaurants").then(
      data => { if (active) setCatalog(data); },
      () => { if (active) setCatalog("failed"); },
    );
    return () => { active = false; };
  }, [attempt]);

  return <>
    {!restaurant && <>
      {addresses.length > 0 && <label className={styles.choice}>
        {en ? "Deliver to" : "التوصيل إلى"}
        <select value={selection && "id" in selection ? selection.id : ""}
          onChange={event => select(addresses.find(row => row.id === Number(event.target.value)) ?? null)}>
          {addresses.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}
        </select>
      </label>}
      <Link href={root + "/account/addresses"}>{en ? "Manage addresses" : "إدارة العناوين"}</Link>
    </>}
    {catalog === "failed" ?
      <button type="button" onClick={() => { setCatalog(undefined); retry(attempt + 1); }}>
        {en ? "Retry loading restaurants" : "إعادة تحميل المطاعم"}
      </button> :
      <label className={styles.choice}>
        {en ? "Check delivery from" : "تحقق من التوصيل من"}
        <select disabled={!catalog?.items.length} value={restaurant} onChange={event => choose(event.target.value)}>
          <option value="">{catalog?.items.length === 0 ?
            (en ? "No restaurants available" : "لا توجد مطاعم متاحة") :
            (en ? "Choose a restaurant" : "اختر مطعمًا")}</option>
          {catalog?.items.map(row => <option key={row.id} value={row.id}>{row.name[locale]}</option>)}
        </select>
      </label>}
    {restaurant && <>
      <Coverage key={restaurant} restaurantId={restaurant} root={root} en={en} />
      <small>{en ? "These terms are separate from the demo total. A real order requires a new quote." :
        "هذه الرسوم منفصلة عن الإجمالي التجريبي. يتطلب الطلب الفعلي عرض سعر جديدًا."}</small>
    </>}
  </>;
}

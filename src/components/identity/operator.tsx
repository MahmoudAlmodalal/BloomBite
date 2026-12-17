"use client";

import { useState } from "react";
import { api, type Session } from "./api";
import { useAction } from "./action";

type Device = { id: number; native: boolean; created_at: string };

export function Operator({ user }: { user: Session }) {
  const en = user.language === "en";
  const { run, busy, feedback, setNotice } = useAction(en, true);
  const [role, setRole] = useState("restaurant");
  const [target, setTarget] = useState<{ id: number; sessions: Device[] }>();

  return <fieldset disabled={busy}>
    <details>
      <summary>{en ? "Invite staff" : "دعوة موظف"}</summary>
      <form method="post" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form));
        void run(async () => {
          await api("staff/invite", { ...values, grant_id: user.grant_id }, user.id);
          form.reset();
          setNotice(en ? "Invitation sent." : "أُرسلت الدعوة.");
        });
      }}>
        <label>{en ? "Recipient email" : "بريد المستلم"}<input type="email" name="email" required /></label>
        <label>{en ? "Role" : "الدور"}
          <select name="role" value={role} onChange={e => setRole(e.target.value)}>
            <option value="restaurant">{en ? "Restaurant · Kitchen" : "مطعم · المطبخ"}</option>
            <option value="platform">{en ? "Platform" : "المنصة"}</option>
            <option value="driver">{en ? "Driver" : "سائق"}</option>
          </select>
        </label>
        {role === "restaurant" && <label>{en ? "Restaurant ID" : "معرف المطعم"}<input name="restaurant_id" required /></label>}
        <button type="submit">{en ? "Send invitation" : "إرسال الدعوة"}</button>
      </form>
    </details>
    {feedback}
    <form method="post" onSubmit={event => {
      event.preventDefault();
      const id = Number(new FormData(event.currentTarget).get("user_id"));
      void run(async () => {
        const { sessions } = await api<{sessions: Device[]}>("staff/sessions", { user_id: id, grant_id: user.grant_id }, user.id);
        setTarget({ id, sessions });
      });
    }}>
      <label>{en ? "User ID" : "معرف المستخدم"}<input type="number" min={1} name="user_id" required onChange={() => setTarget(undefined)} /></label>
      <button type="submit">{en ? "View sessions" : "عرض الجلسات"}</button>
    </form>
    {target && <>
      {target.sessions.map(device => <button type="button" key={device.id} onClick={() => {
        if (!window.confirm((en ? "Revoke session " : "إلغاء الجلسة ") + device.id + "?")) return;
        void run(async () => {
          await api("staff/revoke", { session_id: device.id, grant_id: user.grant_id }, user.id);
          if (target.id === user.id) window.location.reload();
          setTarget({ ...target, sessions: target.sessions.filter(other => other.id !== device.id) });
          setNotice(en ? "Session revoked." : "تم إلغاء الجلسة.");
        });
      }}>{en ? "Revoke" : "إلغاء"} #{device.id} · {device.native ? "Flutter" : "Web"} · {new Date(device.created_at).toLocaleString(user.language)}</button>)}
      <button type="button" onClick={() => {
        if (!window.confirm((en ? "Suspend this account on all devices? " : "تعليق الحساب على جميع الأجهزة؟ ") + target.id)) return;
        void run(async () => {
          await api("staff/suspend", { user_id: target.id, grant_id: user.grant_id }, user.id);
          if (target.id === user.id) window.location.reload();
          setTarget(undefined);
          setNotice(en ? "Account suspended." : "تم تعليق الحساب.");
        });
      }}>{en ? "Suspend account" : "تعليق الحساب"} #{target.id}</button>
    </>}
  </fieldset>;
}

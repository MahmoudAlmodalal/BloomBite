"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { parsePreview, qaPreviews } from "@/lib/qa-preview";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, appRoot, clearDevice, markAuthenticated, readSession, replaceSession, RequestError, type Session } from "./api";
import { Auth, type Scene } from "./auth";
import { Privacy, SupportEmail } from "./privacy";
import { Profile } from "./profile";
import { SavedPaymentMethods } from "@/components/account/saved-payment-methods";
import { Workspaces } from "./workspaces";
import { useAction } from "./action";
import { resolveDashboardReturnTo } from "@/components/dashboard/paths";
import styles from "./identity.module.css";

const destinations = ["/account", "/account/edit", "/account/settings", "/account/settings/language", "/checkout", "/checkout/payment-failed"];
const allowedSearchParams = new Set(["q", "from", "min_price", "max_price", "sort", "coverage"]);
const safeHashPattern = /^#[a-zA-Z0-9:_-]{1,120}$/;
const orderPathPattern = /^\/orders\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function resolveReturnDestination(raw: string | null): string {
  if (!raw) return "/account";
  const dashboardTarget = resolveDashboardReturnTo(raw);
  if (dashboardTarget) return dashboardTarget;
  if (destinations.includes(raw) || (qaPreviews && raw === "/checkout?demo=1") || raw === "/cart" || raw === "/account/favorites") {
    return raw;
  }
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) {
    return "/account";
  }
  let parsed: URL;
  try {
    parsed = new URL(raw, "https://bloombite.local");
  } catch {
    return "/account";
  }
  if (parsed.origin !== "https://bloombite.local" || parsed.username || parsed.password) return "/account";
  const normalizedPath = parsed.pathname.replace(/^\/(?:en\/dark|ar\/dark|en)(?=\/)/, "");
  if (normalizedPath === "/help") {
    const reference = parsed.searchParams.get("case");
    const order = parsed.searchParams.get("order");
    if (reference && /^SC-[A-F0-9]{8}$/.test(reference)) return `/help?case=${reference}`;
    return order && orderPathPattern.test("/orders/" + order) ? `/help?order=${order}` : "/help";
  }
  if (normalizedPath === "/inbox") {
    return parsed.searchParams.get("filter") === "unread" ? "/inbox?filter=unread" : "/inbox";
  }
  if (normalizedPath === "/orders" || orderPathPattern.test(normalizedPath)) return normalizedPath;
  if (normalizedPath !== "/search") return "/account";
  const params = new URLSearchParams();
  for (const [key, value] of parsed.searchParams) {
    if (allowedSearchParams.has(key)) params.set(key, value);
  }
  const hash = safeHashPattern.test(parsed.hash) ? parsed.hash : "";
  return `/search${params.size ? `?${params}` : ""}${hash}`;
}

export default function Identity({ children, supportEmail }: { children?: ReactNode; supportEmail?: string }) {
  const path = usePathname();
  const prefix = path.match(/^\/(en\/dark|ar\/dark|en)\//)?.[1];
  const root = prefix ? "/" + prefix : "";
  const route = path.slice(root.length);
  const en = root.startsWith("/en");
  const search = useSearchParams();
  const rawReturn = search.get("returnTo") || search.get("next");
  const dashboardReturn = resolveDashboardReturnTo(rawReturn);
  const destinationRoute =
    route === "/checkout" && parsePreview(search.get("demo"))
      ? "/checkout?demo=1"
      : route === "/account" && dashboardReturn
        ? `/account?returnTo=${encodeURIComponent(dashboardReturn)}`
        : route;
  const destination = resolveReturnDestination(rawReturn);
  const privatePage = destinations.includes(route);
  const [user, setUser] = useState<Session>();
  const [offline, setOffline] = useState(false);
  const { feedback, run, busy } = useAction(en, true);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const session = await readSession();
        if (!current) return;
        markAuthenticated();
        const preferred = appRoot(session.language, session.theme);
        const customer = session.grants.some(g => g.id === session.grant_id && g.role === "customer");
        if (children && !customer) window.location.replace(preferred + "/account");
        else if (preferred !== root) window.location.replace(preferred + destinationRoute);
        else setUser(session);
      } catch (error) {
        if (!current) return;
        if (error instanceof RequestError && [401, 403].includes(error.status)) {
          clearDevice(route.startsWith("/checkout") || route === "/cart");
          window.location.replace(root + "/sign-in?returnTo=" + encodeURIComponent(destinationRoute));
        } else setOffline(true);
      }
    }
    if (privatePage) void load();
    return () => {
      current = false;
    };
  }, [root, route, destinationRoute, privatePage, children]);

  if (user && children) return children;
  const home = root || "/";
  return <main className={styles.page} data-auth={!privatePage} lang={en ? "en" : "ar"} dir={en ? "ltr" : "rtl"} data-theme={root.endsWith("/dark") ? "dark" : "light"}>
    <div className={styles.card}>
      <header>
        <a href={home}>BloomBite</a>
        {user ? <button className={styles.link} type="button" disabled={busy} onClick={() => run(async () => {
          await api("auth/logout", {}, user.id);
          replaceSession("/sign-in");
        })}>{en ? "Sign out" : "تسجيل الخروج"}</button> :
        <a href={home}>{en ? "Browse as guest" : "تصفح كزائر"}</a>}
      </header>
      {feedback}
      {!privatePage ? <>
        <Auth key={path} initial={route.slice(1) as Scene} en={en} destination={destination} />
        <Privacy en={en} />
        <SupportEmail en={en} supportEmail={supportEmail} />
      </> :
        offline ? <button type="button" onClick={() => location.reload()}>{en ? "Retry" : "حاول مجددًا"}</button> :
        !user ? <p>{en ? "Checking session…" : "جارٍ التحقق من الجلسة…"}</p> : <>
          <section><h1>{en ? "Account" : "حسابي"}</h1><p dir="ltr">{user.email}</p></section>
          <Workspaces user={user} returnTo={route === "/account" ? dashboardReturn ?? undefined : undefined} />
          {user.grants.some(g => g.id === user.grant_id && g.role === "customer") && <>
            <Link href={root + "/inbox"}>{en ? "Inbox" : "صندوق الوارد"}</Link>
            <Link href={root + "/help"}>{en ? "Help and support" : "المساعدة والدعم"}</Link>
            <Link href={root + "/account/addresses"}>{en ? "Delivery address" : "عنوان التوصيل"}</Link>
            <Link href={root + "/account/favorites"}>{en ? "Favorites" : "المفضلة"}</Link>
            <SavedPaymentMethods en={en} userId={user.id} />
            <Profile user={user} supportEmail={supportEmail} />
          </>}
        </>}
    </div>
  </main>;
}

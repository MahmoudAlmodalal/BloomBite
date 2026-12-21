"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { appRoot, clearDevice, replaceSession, sessionChannel } from "@/components/identity/api";
import { DashboardShell, type DashboardNavItem } from "./shell";
import { AccessDeniedState, ErrorRetryState, LoadingState, NoticeBanner } from "./feedback";
import {
  ADMIN_OVERVIEW_READ_KEY,
  buildIdentityScopeKey,
  createInFlightReadCoordinator,
  DASHBOARD_SESSION_READ_KEY,
  isAbortError,
  logoutDashboardSession,
  readAdminOverview,
  readDashboardSession,
  RequestError,
  selectDashboardWorkspace,
  type AdminOverview,
  type DashboardGrant,
  type DashboardSession,
  type InFlightReadCoordinator,
} from "./api";
import { buildDashboardSectionHref, dashboardPathFromLocation } from "./paths";
import { getAdminSectionMeta } from "./admin-sections";
import {
  PlatformMfaCard,
  workspaceGrantLabel,
  WorkspaceSwitcher,
} from "./workspace-controls";
import styles from "./shell-views.module.css";

export type AdminShellContextValue = {
  session: DashboardSession;
  overview: AdminOverview;
  activeGrant: DashboardGrant;
  scopeKey: string;
  reads: InFlightReadCoordinator;
  en: boolean;
  lang: "ar" | "en";
  dir: "rtl" | "ltr";
  theme: "light" | "dark";
  switching: boolean;
  switchWorkspace: (grantId: number) => Promise<void>;
  reload: () => void;
};

const AdminShellContext = createContext<AdminShellContextValue | null>(null);

export function useAdminShell(): AdminShellContextValue {
  const value = useContext(AdminShellContext);
  if (!value) {
    throw new Error("useAdminShell must be used inside AdminShell");
  }
  return value;
}

type AdminPhase = "loading" | "ready" | "mfa_gate" | "denied" | "error";

function AdminShellInner({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchString = searchParams.toString();
  const currentPath = useMemo(
    () => dashboardPathFromLocation(pathname, searchString, "/admin"),
    [pathname, searchString],
  );
  const currentPathRef = useRef(currentPath);
  useEffect(() => {
    currentPathRef.current = currentPath;
  }, [currentPath]);

  const [phase, setPhase] = useState<AdminPhase>("loading");
  const [session, setSession] = useState<DashboardSession | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [pendingPlatformGrant, setPendingPlatformGrant] = useState<DashboardGrant | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const reads = useMemo(() => createInFlightReadCoordinator(), []);
  const controllerRef = useRef<AbortController | null>(null);
  const epochRef = useRef(0);
  const expectedScopeRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      reads.clear();
    };
  }, [reads]);

  const abortAndClear = useCallback(
    (nextPhase: AdminPhase = "loading") => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      epochRef.current += 1;
      expectedScopeRef.current = null;
      reads.clear();
      setSwitching(false);
      setSession(null);
      setOverview(null);
      setPendingPlatformGrant(null);
      setSwitchError(null);
      setErrorCode(undefined);
      setPhase(nextPhase);
    },
    [reads],
  );

  const redirectToSignIn = useCallback(() => {
    abortAndClear("loading");
    clearDevice();
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentPathRef.current)}`);
  }, [abortAndClear]);

  const [refreshTick, setRefreshTick] = useState(0);

  const load = useCallback(
    (preserveSwitchError = false) => {
      controllerRef.current?.abort();
      epochRef.current += 1;
      reads.clear();
      setSwitching(false);
      if (!preserveSwitchError) setSwitchError(null);
      setErrorCode(undefined);
      setOverview(null);
      setPendingPlatformGrant(null);
      setPhase("loading");
      setRefreshTick(tick => tick + 1);
    },
    [reads],
  );

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const nextSession = await reads.read(
          "session:current",
          DASHBOARD_SESSION_READ_KEY,
          signal => readDashboardSession(signal),
          controller.signal,
        );
        if (controller.signal.aborted || epoch !== epochRef.current) return;

        const scopeKey = buildIdentityScopeKey(nextSession.id, nextSession.grant_id);
        if (expectedScopeRef.current && expectedScopeRef.current !== scopeKey) {
          reads.clear();
          setSession(null);
          setOverview(null);
        }
        expectedScopeRef.current = scopeKey;
        setSession(nextSession);

        const platformGrant = nextSession.grants.find(grant => grant.role === "platform") ?? null;
        const activeGrant =
          nextSession.grants.find(grant => grant.id === nextSession.grant_id) ?? null;

        if (!platformGrant) {
          setPhase("denied");
          setErrorCode("403");
          return;
        }

        if (activeGrant?.role !== "platform" || !nextSession.mfa_verified) {
          setPendingPlatformGrant(platformGrant);
          setPhase("mfa_gate");
          return;
        }

        const nextOverview = await reads.read(
          scopeKey,
          ADMIN_OVERVIEW_READ_KEY,
          signal => readAdminOverview(nextSession.id, signal),
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          epoch !== epochRef.current ||
          expectedScopeRef.current !== scopeKey
        ) {
          return;
        }
        setOverview(nextOverview);
        setPhase("ready");
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) {
          return;
        }
        if (error instanceof RequestError && error.status === 401) {
          abortAndClear("loading");
          clearDevice();
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentPathRef.current)}`);
          return;
        }
        if (error instanceof RequestError && error.status === 403) {
          setOverview(null);
          setErrorCode("403");
          setPhase("denied");
          return;
        }
        setOverview(null);
        setErrorCode(error instanceof RequestError ? String(error.status) : undefined);
        setPhase("error");
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [refreshTick, abortAndClear, reads]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== sessionChannel) return;
      abortAndClear("loading");
      clearDevice();
      setRefreshTick(tick => tick + 1);
    }
    function handlePageHide() {
      abortAndClear("loading");
    }
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        abortAndClear("loading");
        window.location.reload();
      }
    }
    window.addEventListener("storage", handleStorage);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [abortAndClear]);

  const lang: "ar" | "en" = session?.language === "en" ? "en" : "ar";
  const en = lang === "en";
  const dir: "rtl" | "ltr" = en ? "ltr" : "rtl";
  const theme: "light" | "dark" = session?.theme === "dark" ? "dark" : "light";
  const preferredRoot = session ? appRoot(lang, theme) : "";
  const accountHref = `${preferredRoot}/account?returnTo=${encodeURIComponent(currentPath)}`;

  const activeGrant = useMemo(
    () => session?.grants.find(grant => grant.id === session.grant_id) ?? null,
    [session],
  );

  const switchWorkspace = useCallback(
    async (grantId: number) => {
      if (!session) return;
      const target = session.grants.find(grant => grant.id === grantId);
      if (!target) return;

      setSwitchError(null);
      if (target.role === "platform" && !session.mfa_verified) {
        setPendingPlatformGrant(target);
        setPhase("mfa_gate");
        return;
      }

      controllerRef.current?.abort();
      reads.clear();
      const epoch = ++epochRef.current;
      const controller = new AbortController();
      controllerRef.current = controller;

      setSwitching(true);
      setOverview(null);
      setPhase("loading");

      try {
        await selectDashboardWorkspace(grantId, session.id, controller.signal);
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        reads.clear();

        // replaceSession clears device storage and broadcasts bloombite-session after POST commits.
        if (target.role === "customer") {
          replaceSession(`${appRoot(session.language, session.theme)}/account`);
          return;
        }
        if (target.role === "restaurant" || target.role === "driver") {
          replaceSession("/workspace");
          return;
        }
        replaceSession(currentPath);
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (error instanceof RequestError && error.status === 401) {
          redirectToSignIn();
          return;
        }
        if (error instanceof RequestError && error.data?.error === "mfa_required") {
          setPendingPlatformGrant(target);
          setPhase("mfa_gate");
          return;
        }
        setSwitchError(
          en
            ? "Could not switch workspace. Please try again."
            : "تعذّر تبديل مساحة العمل. يرجى المحاولة مجددًا.",
        );
        load(true);
      } finally {
        if (epoch === epochRef.current) {
          setSwitching(false);
        }
      }
    },
    [session, currentPath, en, load, reads, redirectToSignIn],
  );

  const handleSignOut = useCallback(async () => {
    const userId = session?.id;
    abortAndClear("loading");
    try {
      if (userId) await logoutDashboardSession(userId);
    } catch {
      /* Clear client session regardless of transport error. */
    }
    replaceSession("/sign-in");
  }, [session?.id, abortAndClear]);

  const navItems: DashboardNavItem[] = useMemo(() => {
    if (phase !== "ready" || !overview || !session) return [];
    const items: DashboardNavItem[] = [
      {
        id: "overview",
        label: en ? "Admin overview" : "نظرة عامة",
        href: "/admin",
        icon: "Home",
        active: pathname === "/admin",
      },
    ];
    for (const section of overview.sections) {
      const meta = getAdminSectionMeta(section);
      const href = buildDashboardSectionHref(
        section,
        overview.rollout_groups,
        session.grant_id,
      );
      items.push({
        id: section.key,
        label: en ? meta.labelEn : meta.labelAr,
        href,
        icon: meta.icon,
        active: pathname === section.href || pathname.startsWith(`${section.href}/`),
      });
    }
    return items;
  }, [phase, overview, session, en, pathname]);

  const headerActions = session ? (
    <Button
      variant="secondary"
      size="md"
      onClick={() => {
        void handleSignOut();
      }}
    >
      {en ? "Sign out" : "تسجيل الخروج"}
    </Button>
  ) : undefined;

  const pageTitle =
    phase === "mfa_gate"
      ? en
        ? "Verify platform access"
        : "التحقق من صلاحية المنصة"
      : phase === "denied"
        ? en
          ? "Platform access required"
          : "مطلوب صلاحية المنصة"
        : en
          ? "Admin overview"
          : "لوحة الإدارة";

  const pageSubtitle =
    phase === "ready" && activeGrant
      ? workspaceGrantLabel(activeGrant, en)
      : undefined;

  return (
    <DashboardShell
      brand="BloomBite"
      brandHref={preferredRoot || "/"}
      workspaceLabel={en ? "Platform" : "المنصة"}
      title={pageTitle}
      subtitle={pageSubtitle}
      navItems={navItems}
      navLabel={en ? "Platform navigation" : "التنقل في المنصة"}
      openMenuLabel={en ? "Open navigation menu" : "فتح قائمة التنقل"}
      closeMenuLabel={en ? "Close navigation menu" : "إغلاق قائمة التنقل"}
      skipLinkLabel={en ? "Skip to main content" : "الانتقال إلى المحتوى الرئيسي"}
      headerActions={headerActions}
      lang={lang}
      dir={dir}
      theme={theme}
    >
      {switchError && <NoticeBanner tone="error">{switchError}</NoticeBanner>}

      {phase === "loading" && (
        <LoadingState
          label={en ? "Checking platform session…" : "جارٍ التحقق من جلسة المنصة…"}
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load admin workspace" : "تعذّر تحميل لوحة الإدارة"}
          description={
            en
              ? "The session service could not be reached. Retry without losing your place."
              : "تعذّر الاتصال بخدمة الجلسات. أعد المحاولة دون فقدان موقعك."
          }
          errorCode={errorCode}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            void load();
          }}
        />
      )}

      {phase === "denied" && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "Your active account or workspace does not have permission to open platform tools."
              : "حسابك أو مساحة العمل النشطة لا تملك صلاحية فتح أدوات المنصة."
          }
          code={errorCode ?? "403"}
          action={
            <div className={styles.compactActions}>
              <a className={styles.utilityLink} href={session ? accountHref : "/sign-in"}>
                {session
                  ? en
                    ? "Go to account"
                    : "الذهاب إلى حسابي"
                  : en
                    ? "Sign in"
                    : "تسجيل الدخول"}
              </a>
              {session?.grants.some(
                grant => grant.role === "restaurant" || grant.role === "driver",
              ) && (
                <a className={styles.utilityLink} href="/workspace">
                  {en ? "Open workspace" : "فتح مساحة العمل"}
                </a>
              )}
            </div>
          }
        />
      )}

      {phase === "mfa_gate" && session && pendingPlatformGrant && (
        <div className={styles.stack}>
          {!session.mfa_verified ? (
            <PlatformMfaCard
              userId={session.id}
              en={en}
              onUnauthorized={redirectToSignIn}
              onVerified={async signal => {
                reads.clear();
                await selectDashboardWorkspace(pendingPlatformGrant.id, session.id, signal);
                reads.clear();
                replaceSession(currentPath);
              }}
              onCancel={() => {
                router.push(accountHref);
              }}
              cancelLabel={en ? "Back to account" : "العودة إلى حسابي"}
            />
          ) : (
            <section className={styles.switcherBar}>
              <div className={styles.stack}>
                <h2 className={styles.sectionGroupHeading}>
                  {en
                    ? "Switch to your platform workspace"
                    : "التبديل إلى مساحة عمل المنصة"}
                </h2>
                <p className={styles.moduleDescription}>
                  {en
                    ? "Your authenticator is verified. Switch workspaces to open this platform route."
                    : "تم التحقق من تطبيق المصادقة. بدّل مساحة العمل لفتح صفحة المنصة هذه."}
                </p>
                <div className={styles.compactActions}>
                  <Button
                    variant="primary"
                    size="md"
                    loading={switching}
                    onClick={() => {
                      void switchWorkspace(pendingPlatformGrant.id);
                    }}
                  >
                    {workspaceGrantLabel(pendingPlatformGrant, en)}
                  </Button>
                  <a className={styles.utilityLink} href={accountHref}>
                    {en ? "Back to account" : "العودة إلى حسابي"}
                  </a>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {phase === "ready" && session && overview && activeGrant && (
        <AdminShellContext.Provider
          value={{
            session,
            overview,
            activeGrant,
            scopeKey: buildIdentityScopeKey(session.id, session.grant_id),
            reads,
            en,
            lang,
            dir,
            theme,
            switching,
            switchWorkspace,
            reload: () => {
              void load();
            },
          }}
        >
          <WorkspaceSwitcher
            session={session}
            activeGrantId={session.grant_id}
            en={en}
            busy={switching}
            accountHref={accountHref}
            onSelect={grantId => {
              void switchWorkspace(grantId);
            }}
          />
          {children}
        </AdminShellContext.Provider>
      )}
    </DashboardShell>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <DashboardShell
          brand="BloomBite"
          brandHref="/"
          workspaceLabel="المنصة"
          title="لوحة الإدارة"
          lang="ar"
          dir="rtl"
          theme="light"
        >
          <LoadingState label="جارٍ التحقق من جلسة المنصة…" />
        </DashboardShell>
      }
    >
      <AdminShellInner>{children}</AdminShellInner>
    </Suspense>
  );
}

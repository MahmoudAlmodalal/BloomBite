"use client";

import { usePathname, useSearchParams } from "next/navigation";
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
import { DetailGrid, LtrValue, StatusBadge } from "./detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "./feedback";
import {
  broadcastWorkspaceSwitch,
  isAbortError,
  logoutDashboardSession,
  readDashboardSession,
  readDashboardWorkspace,
  RequestError,
  selectDashboardWorkspace,
  type DashboardGrant,
  type DashboardSession,
  type DashboardWorkspaceScope,
} from "./api";
import { dashboardPathFromLocation } from "./paths";
import {
  memberRoleText,
  PlatformMfaCard,
  workspaceGrantLabel,
  WorkspaceSwitcher,
} from "./workspace-controls";
import styles from "./shell-views.module.css";
import baseStyles from "./dashboard.module.css";

export type WorkspaceShellContextValue = {
  session: DashboardSession;
  scope: DashboardWorkspaceScope;
  activeGrant: DashboardGrant;
  en: boolean;
  lang: "ar" | "en";
  dir: "rtl" | "ltr";
  theme: "light" | "dark";
  accountHref: string;
  switching: boolean;
  switchWorkspace: (grantId: number) => Promise<void>;
  reload: () => void;
};

const WorkspaceShellContext = createContext<WorkspaceShellContextValue | null>(null);

export function useWorkspaceShell(): WorkspaceShellContextValue {
  const value = useContext(WorkspaceShellContext);
  if (!value) {
    throw new Error("useWorkspaceShell must be used inside WorkspaceShell");
  }
  return value;
}

type WorkspacePhase = "loading" | "ready" | "select_workspace" | "mfa_gate" | "denied" | "error";

type WorkspaceShellProps = { children: ReactNode; promotions: boolean };

function WorkspaceShellInner({ children, promotions }: WorkspaceShellProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchString = searchParams.toString();
  const currentPath = useMemo(
    () => dashboardPathFromLocation(pathname, searchString, "/workspace"),
    [pathname, searchString],
  );

  const [phase, setPhase] = useState<WorkspacePhase>("loading");
  const [session, setSession] = useState<DashboardSession | null>(null);
  const [scope, setScope] = useState<DashboardWorkspaceScope | null>(null);
  const [pendingPlatformGrant, setPendingPlatformGrant] = useState<DashboardGrant | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const controllerRef = useRef<AbortController | null>(null);
  const epochRef = useRef(0);
  const expectedScopeRef = useRef<string | null>(null);

  const abortAndClear = useCallback((nextPhase: WorkspacePhase = "loading") => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    epochRef.current += 1;
    expectedScopeRef.current = null;
    setSwitching(false);
    setSession(null);
    setScope(null);
    setPendingPlatformGrant(null);
    setSwitchError(null);
    setErrorCode(undefined);
    setPhase(nextPhase);
  }, []);

  const redirectToSignIn = useCallback(() => {
    abortAndClear("loading");
    clearDevice();
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentPath)}`);
  }, [abortAndClear, currentPath]);

  const [refreshTick, setRefreshTick] = useState(0);

  const load = useCallback((preserveSwitchError = false) => {
    controllerRef.current?.abort();
    epochRef.current += 1;
    setSwitching(false);
    if (!preserveSwitchError) setSwitchError(null);
    setErrorCode(undefined);
    setScope(null);
    setPendingPlatformGrant(null);
    setPhase("loading");
    setRefreshTick(tick => tick + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const nextSession = await readDashboardSession(controller.signal);
        if (controller.signal.aborted || epoch !== epochRef.current) return;

        const scopeKey = `${nextSession.id}:${nextSession.grant_id ?? "none"}`;
        if (expectedScopeRef.current && expectedScopeRef.current !== scopeKey) {
          setSession(null);
          setScope(null);
        }
        expectedScopeRef.current = scopeKey;
        setSession(nextSession);

        const workspaceGrants = nextSession.grants.filter(
          grant => grant.role === "restaurant" || grant.role === "driver",
        );
        const activeGrant =
          nextSession.grants.find(grant => grant.id === nextSession.grant_id) ?? null;

        if (workspaceGrants.length === 0) {
          setErrorCode("403");
          setPhase("denied");
          return;
        }

        if (!activeGrant || (activeGrant.role !== "restaurant" && activeGrant.role !== "driver")) {
          setPhase("select_workspace");
          return;
        }

        const nextScope = await readDashboardWorkspace(
          activeGrant.id,
          nextSession.id,
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          epoch !== epochRef.current ||
          expectedScopeRef.current !== scopeKey
        ) {
          return;
        }
        if (nextScope.id !== activeGrant.id || nextScope.role !== activeGrant.role) {
          setScope(null);
          setErrorCode("403");
          setPhase("denied");
          return;
        }
        setScope(nextScope);
        setPhase("ready");
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) {
          return;
        }
        if (error instanceof RequestError && error.status === 401) {
          abortAndClear("loading");
          clearDevice();
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentPath)}`);
          return;
        }
        if (error instanceof RequestError && error.status === 403) {
          setScope(null);
          setErrorCode("403");
          setPhase("denied");
          return;
        }
        setScope(null);
        setErrorCode(error instanceof RequestError ? String(error.status) : undefined);
        setPhase("error");
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [refreshTick, currentPath, abortAndClear]);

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

  const workspaceGrants = useMemo(
    () =>
      session?.grants.filter(
        grant => grant.role === "restaurant" || grant.role === "driver",
      ) ?? [],
    [session],
  );

  const switchWorkspace = useCallback(
    async (grantId: number) => {
      if (!session) return;
      const target = session.grants.find(grant => grant.id === grantId);
      if (!target) return;

      setSwitchError(null);
      if (target.role === "platform" && !session.mfa_verified) {
        controllerRef.current?.abort();
        epochRef.current += 1;
        setPendingPlatformGrant(target);
        setPhase("mfa_gate");
        return;
      }

      // Immediately discard local workspace data and cancel in-flight reads.
      controllerRef.current?.abort();
      const epoch = ++epochRef.current;
      const controller = new AbortController();
      controllerRef.current = controller;
      expectedScopeRef.current = `${session.id}:${grantId}`;

      setSwitching(true);
      setScope(null);
      setPhase("loading");

      try {
        await selectDashboardWorkspace(grantId, session.id, controller.signal);
        if (controller.signal.aborted || epoch !== epochRef.current) return;

        // Notify other tabs strictly after the server commits the new grant.
        if (target.role === "platform") {
          replaceSession("/admin");
          return;
        }
        if (target.role === "customer") {
          replaceSession(`${appRoot(session.language, session.theme)}/account`);
          return;
        }
        broadcastWorkspaceSwitch();
        setSwitching(false);
        load();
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
    [session, en, load, redirectToSignIn],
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

  // Strictly restaurant/driver navigation — never include platform admin routes here.
  const navItems: DashboardNavItem[] = useMemo(() => {
    if (phase !== "ready" || !scope || !session) return [];
    const items: DashboardNavItem[] = [
      {
        id: "workspace-overview",
        label: en ? "Workspace overview" : "نظرة عامة على مساحة العمل",
        href: "/workspace",
        icon: "Home",
        active: pathname === "/workspace",
      },
      {
        id: "workspace-tools",
        label:
          scope.role === "driver"
            ? en
              ? "Driver tools"
              : "أدوات السائق"
            : en
              ? "Restaurant tools"
              : "أدوات المطعم",
        href: `${preferredRoot}/account`,
        icon: scope.role === "driver" ? "MapPin" : "Bag",
      },
    ];
    const tools = scope.role === "driver"
      ? [["balance", "Shift balance", "رصيد الوردية"]]
      : [
          ["menu", "Menu and service", "القائمة والخدمة"],
          ["kitchen", "Kitchen", "المطبخ"],
          ...(scope.member_role === "owner" || scope.member_role === "manager"
            ? [["statements", "Restaurant statements", "كشوف حساب المطعم"]]
            : []),
          ...(scope.member_role === "owner"
            ? [["zones", "Delivery zones", "مناطق التوصيل"]]
            : []),
          ...(scope.member_role === "owner" && promotions
            ? [["promotions", "Promotions", "العروض"]]
            : []),
        ];
    for (const [id, english, arabic] of tools) {
      const href = "/workspace/" + id;
      items.push({
        id, href, label: en ? english : arabic, active: pathname === href,
        icon: id === "zones" || id === "balance" ? "MapPin" : "Bag",
      });
    }
    return items;
  }, [phase, scope, session, en, pathname, preferredRoot, promotions]);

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

  const workspacePill =
    phase === "ready" && scope
      ? scope.role === "driver"
        ? en
          ? "Driver"
          : "سائق"
        : en
          ? "Restaurant"
          : "مطعم"
      : en
        ? "Workspace"
        : "مساحة العمل";

  const pageTitle =
    phase === "ready" && scope
      ? scope.restaurant_name ?? (scope.role === "driver" ? (en ? "Driver workspace" : "مساحة عمل السائق") : (en ? "Workspace" : "مساحة العمل"))
      : phase === "select_workspace"
        ? en
          ? "Choose a workspace"
          : "اختر مساحة العمل"
        : phase === "mfa_gate"
          ? en
            ? "Verify platform access"
            : "التحقق من صلاحية المنصة"
          : en
            ? "Workspace"
            : "مساحة العمل";

  const pageSubtitle =
    phase === "ready" && scope ? workspaceGrantLabel(scope, en) : undefined;

  return (
    <DashboardShell
      brand="BloomBite"
      brandHref={preferredRoot || "/"}
      workspaceLabel={workspacePill}
      title={pageTitle}
      subtitle={pageSubtitle}
      navItems={navItems}
      navLabel={en ? "Workspace navigation" : "التنقل في مساحة العمل"}
      openMenuLabel={en ? "Open navigation menu" : "فتح قائمة التنقل"}
      closeMenuLabel={en ? "Close navigation menu" : "إغلاق قائمة التنقل"}
      skipLinkLabel={en ? "Skip to main content" : "الانتقال إلى المحتوى الرئيسي"}
      headerActions={headerActions}
      lang={lang}
      dir={dir}
      theme={theme}
    >
      {switchError && <NoticeBanner tone="error">{switchError}</NoticeBanner>}

      {phase === "loading" && session && session.grants.length > 1 && (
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
      )}

      {phase === "loading" && (
        <LoadingState
          label={en ? "Loading workspace…" : "جارٍ تحميل مساحة العمل…"}
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load workspace" : "تعذّر تحميل مساحة العمل"}
          description={
            en
              ? "The workspace details could not be loaded right now. Retry when ready."
              : "تعذّر تحميل تفاصيل مساحة العمل حاليًا. أعد المحاولة."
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
          title={en ? "No workspace access" : "لا توجد صلاحية لمساحة العمل"}
          description={
            en
              ? "Your account does not currently have an active restaurant or driver workspace."
              : "لا يملك حسابك حاليًا مساحة عمل نشطة لمطعم أو سائق."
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
              {session?.grants.some(grant => grant.role === "platform") &&
                session.mfa_verified && (
                  <a className={styles.utilityLink} href="/admin">
                    {en ? "Admin overview" : "لوحة الإدارة"}
                  </a>
                )}
            </div>
          }
        />
      )}

      {phase === "select_workspace" && session && (
        <section className={baseStyles.surfaceCard}>
          <div className={baseStyles.cardHeader}>
            <h2 className={baseStyles.cardTitle}>
              {en ? "Select a restaurant or driver workspace" : "اختر مساحة عمل مطعم أو سائق"}
            </h2>
            <p className={baseStyles.cardDescription}>
              {en
                ? "Platform and customer views stay separate from your active workspace."
                : "تبقى صفحات المنصة والعميل منفصلة عن مساحة العمل النشطة."}
            </p>
          </div>
          <div className={styles.workspaceOptionList}>
            {workspaceGrants.map(grant => (
              <button
                key={grant.id}
                type="button"
                className={styles.workspaceOption}
                disabled={switching}
                onClick={() => {
                  void switchWorkspace(grant.id);
                }}
              >
                <span>{workspaceGrantLabel(grant, en)}</span>
                <StatusBadge tone="neutral">
                  {en ? "Open" : "فتح"}
                </StatusBadge>
              </button>
            ))}
          </div>
          <div className={styles.compactActions}>
            <a className={styles.utilityLink} href={accountHref}>
              {en ? "Back to account" : "العودة إلى حسابي"}
            </a>
          </div>
        </section>
      )}

      {phase === "mfa_gate" && session && pendingPlatformGrant && (
        <PlatformMfaCard
          userId={session.id}
          en={en}
          onUnauthorized={redirectToSignIn}
          onVerified={async signal => {
            await selectDashboardWorkspace(pendingPlatformGrant.id, session.id, signal);
            replaceSession("/admin");
          }}
          onCancel={() => {
            load();
          }}
          cancelLabel={en ? "Stay in workspace" : "البقاء في مساحة العمل"}
        />
      )}

      {phase === "ready" && session && scope && activeGrant && (
        <WorkspaceShellContext.Provider
          value={{
            session,
            scope,
            activeGrant,
            en,
            lang,
            dir,
            theme,
            accountHref,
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
        </WorkspaceShellContext.Provider>
      )}
    </DashboardShell>
  );
}

export function WorkspaceShell({ children, promotions }: WorkspaceShellProps) {
  return (
    <Suspense
      fallback={
        <DashboardShell
          brand="BloomBite"
          brandHref="/"
          workspaceLabel="مساحة العمل"
          title="مساحة العمل"
          lang="ar"
          dir="rtl"
          theme="light"
        >
          <LoadingState label="جارٍ تحميل مساحة العمل…" />
        </DashboardShell>
      }
    >
      <WorkspaceShellInner promotions={promotions}>{children}</WorkspaceShellInner>
    </Suspense>
  );
}

export function WorkspaceOverview() {
  const { session, scope, en, accountHref } = useWorkspaceShell();
  const memberRole = memberRoleText(scope.member_role, en);

  return (
    <div className={styles.stack}>
      <DetailGrid
        title={scope.restaurant_name ?? (en ? "Driver workspace" : "مساحة عمل السائق")}
        description={
          en
            ? "Your restaurant and driver tools stay isolated from customer shopping and platform administration."
            : "تبقى أدوات المطعم والسائق معزولة عن تصفح العملاء وإدارة المنصة."
        }
        columns={3}
        items={[
          {
            key: "email",
            label: en ? "Signed in as" : "الحساب النشط",
            value: <LtrValue>{session.email}</LtrValue>,
          },
          {
            key: "role",
            label: en ? "Active role" : "الدور النشط",
            value: (
              <StatusBadge tone="brand">
                {memberRole ?? (scope.role === "driver" ? (en ? "Driver" : "سائق") : (en ? "Restaurant" : "مطعم"))}
              </StatusBadge>
            ),
          },
          ...(scope.restaurant_id
            ? [
                {
                  key: "restaurant-id",
                  label: en ? "Restaurant ID" : "معرّف المطعم",
                  value: <LtrValue mono>{scope.restaurant_id}</LtrValue>,
                },
              ]
            : []),
          ...(scope.member_count !== undefined
            ? [
                {
                  key: "member-count",
                  label: en ? "Active team members" : "الأعضاء النشطون",
                  value: <LtrValue mono>{String(scope.member_count)}</LtrValue>,
                },
              ]
            : []),
        ]}
      />

      <EmptyState
        title={
          scope.role === "driver"
            ? en
              ? "Driver tools are available in Account"
              : "أدوات السائق متاحة في صفحة حسابي"
            : en
              ? "Restaurant management tools are available in Account"
              : "أدوات إدارة المطعم متاحة في صفحة حسابي"
        }
        description={
          en
            ? "Use the workspace switcher above to change restaurants at any time. Previous workspace data is cleared immediately on switch."
            : "استخدم مبدّل مساحات العمل أعلاه للتبديل بين المطاعم في أي وقت. يتم مسح بيانات المساحة السابقة فورًا عند التبديل."
        }
        action={
          <a className={styles.utilityLink} href={accountHref}>
            {scope.role === "driver"
              ? en
                ? "Open driver tools"
                : "فتح أدوات السائق"
              : en
                ? "Open restaurant tools"
                : "فتح أدوات المطعم"}
          </a>
        }
      />
    </div>
  );
}

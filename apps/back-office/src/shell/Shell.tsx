import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { AdminPermission } from "@wakeel/contracts/browser";
import {
  Button,
  Card,
  DashboardFrame,
  DashboardPage,
  FRAME_ITEM,
  FrameAccountMenu,
  FrameBrand,
  FrameGroup,
  FrameItemBody,
  FrameNav,
  FrameUtilities,
  FrameUtilitiesProvider,
  LanguageSwitch,
  ThemeSwitch,
  useIdleCallback,
  useTheme,
} from "@wakeel/ui";
import {
  ArrowUpRight,
  Building2,
  CreditCard,
  Gauge,
  LockKeyhole,
  LogOut,
  type LucideIcon,
  Moon,
  PanelLeft,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Tags,
  Users,
} from "lucide-react";
import { Suspense, useSyncExternalStore } from "react";
import { api, isCode } from "../api/client";
import { useMe } from "../api/session";
import { ENDONYM, LOCALES, type Locale, type MessageKey, SHORT_NAME, useLocale, useT } from "../i18n";
import { ErrorState, Loading } from "./States";
import { StepUpProvider } from "./StepUp";

/**
 * The Back Office shell: the gate, the sidebar, and the signed-in administrator.
 *
 * The gate is the important part. `useMe` asks the server what this person may do; a 401, a 403 or
 * an `admin_mfa_required` each gets its own screen and **nothing else renders**. There is no
 * client-side route guard granting anything — every screen's data comes from a route that checks
 * the permission again on the server, so a forged answer here would buy an empty shell.
 */

interface Module {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  /** The permission the server requires for this module's first request. */
  needs: AdminPermission;
}

/** ADR-092: the operator's modules in three labelled groups on the shared dark column. */
const GROUPS: readonly { label: MessageKey; modules: readonly Module[] }[] = [
  {
    label: "nav.groupPlatform",
    modules: [
      { to: "/", label: "nav.overview", icon: Gauge, needs: "overview.read" },
      { to: "/users", label: "nav.users", icon: Users, needs: "users.read" },
      { to: "/workspaces", label: "nav.workspaces", icon: Building2, needs: "workspaces.read" },
    ],
  },
  {
    label: "nav.groupBusiness",
    modules: [
      { to: "/subscriptions", label: "nav.subscriptions", icon: CreditCard, needs: "subscriptions.read" },
      { to: "/plans", label: "nav.plans", icon: Tags, needs: "plans.read" },
    ],
  },
  {
    label: "nav.groupSystem",
    modules: [
      { to: "/integrations", label: "nav.integrations", icon: Plug, needs: "integrations.read" },
      { to: "/admins", label: "nav.admins", icon: ShieldCheck, needs: "admins.read" },
      { to: "/audit", label: "nav.audit", icon: ScrollText, needs: "audit.read" },
      { to: "/settings", label: "nav.settings", icon: Settings, needs: "settings.read" },
    ],
  },
];

/** Where a person goes to fix the two things that can block them. */
const STUDIO_ACCOUNT = "/account/security";
const STUDIO_SIGN_IN = "/sign-in";

function Blocked({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <DashboardFrame>
      <main className="grid min-h-full place-items-center p-9">
        <div className="w-full max-w-chat-column" role="alert">
          <Card>
            <h1 className="text-heading font-semibold" dir="auto">
              {title}
            </h1>
            <p className="text-body text-secondary" dir="auto">
              {body}
            </p>
            {action === undefined ? null : (
              <div>
                <Button type="button" variant="primary" onClick={() => window.location.assign(action.href)}>
                  {action.label}
                </Button>
              </div>
            )}
          </Card>
        </div>
      </main>
    </DashboardFrame>
  );
}

/** The column's folded state, remembered for this browser (as the Studio's is). */
const RAIL_KEY = "wakeel-admin-sidebar";
const railListeners = new Set<() => void>();

function useRailCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(
    (notify) => {
      railListeners.add(notify);
      return () => railListeners.delete(notify);
    },
    () => {
      try {
        return localStorage.getItem(RAIL_KEY) === "collapsed";
      } catch {
        return false;
      }
    },
    () => false,
  );
  const toggle = () => {
    try {
      localStorage.setItem(RAIL_KEY, collapsed ? "expanded" : "collapsed");
    } catch {
      // Without storage the choice lasts for this page only.
    }
    for (const notify of railListeners) notify();
  };
  return [collapsed, toggle];
}

/**
 * The operator's controls at the top end of every page (ADR-101), the same as the Studio's: the
 * theme as one icon button, the language as a two-way switch, and the avatar opening their menu:
 * account security (two-step verification lives in the Studio), the way back to the Studio, and
 * sign out last. They used to be a box at the foot of the column.
 */
function Utilities({ name, email }: { name: string; email: string }) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [theme, toggleTheme] = useTheme();
  return (
    <FrameUtilities label={t("app.controls")}>
      <ThemeSwitch
        theme={theme}
        onToggle={toggleTheme}
        labels={{ toLight: t("app.themeLight"), toDark: t("app.themeDark") }}
        sun={<Sun />}
        moon={<Moon />}
      />
      <LanguageSwitch
        label={t("app.language")}
        value={locale}
        options={LOCALES.map((l) => ({ value: l, short: SHORT_NAME[l], name: ENDONYM[l], lang: l }))}
        onChange={(next) => setLocale(next as Locale)}
      />
      <FrameAccountMenu
        label={t("app.menu")}
        name={name}
        email={email}
        entries={[
          { key: "security", label: t("app.security"), icon: <LockKeyhole />, href: STUDIO_ACCOUNT },
          { key: "studio", label: t("app.openStudio"), icon: <ArrowUpRight className="wk-flip-rtl" />, href: "/" },
        ]}
        signOut={{
          label: t("app.signOut"),
          icon: <LogOut className="wk-flip-rtl" />,
          onSelect: () => {
            // Signed out or not, the Studio's sign-in is where to go next.
            void api.post("/v1/auth/sign-out").finally(() => window.location.assign(STUDIO_SIGN_IN));
          },
        }}
      />
    </FrameUtilities>
  );
}

/** `preload` fetches the other screens' code once the administrator is known (ADR-102 §2). */
export function Shell({ preload }: { preload?: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe();
  useIdleCallback(preload, me.isSuccess);
  const [collapsed, toggleRail] = useRailCollapsed();
  const path = useRouterState({ select: (s) => s.location.pathname });

  if (me.isPending) {
    return (
      <DashboardFrame>
        <DashboardPage>
          <Loading />
        </DashboardPage>
      </DashboardFrame>
    );
  }

  if (me.isError) {
    if (isCode(me.error, "unauthenticated")) {
      return (
        <Blocked
          title={t("access.signInTitle")}
          body={t("access.deniedBody")}
          action={{ href: STUDIO_SIGN_IN, label: t("access.signInAction") }}
        />
      );
    }
    if (isCode(me.error, "admin_mfa_required")) {
      return (
        <Blocked
          title={t("access.mfaTitle")}
          body={t("access.mfaBody")}
          action={{ href: STUDIO_ACCOUNT, label: t("access.mfaAction") }}
        />
      );
    }
    if (isCode(me.error, "admin_forbidden")) {
      return <Blocked title={t("access.deniedTitle")} body={t("access.deniedBody")} />;
    }
    return (
      <DashboardFrame>
        <DashboardPage>
          <ErrorState error={me.error} onRetry={() => void me.refetch()} />
        </DashboardPage>
      </DashboardFrame>
    );
  }

  const allowed = new Set(me.data.permissions);

  return (
    <DashboardFrame
      nav={
        <FrameNav
          label={t("app.name")}
          collapsed={collapsed}
          brand={
            <FrameBrand
              mark={<img src={BRAND.logo.mark} alt="" />}
              name={<span dir="auto">{t("app.name")}</span>}
              collapsed={collapsed}
              onToggle={toggleRail}
              labels={{ expand: t("rail.expand"), collapse: t("rail.collapse") }}
              expandIcon={<PanelLeft />}
              collapseIcon={<PanelLeft />}
            />
          }
        >
          {/* `aria-current="page"` is what tells a screen reader where it is; the notch is the
              visual half of the same fact. A module the role lacks stays listed, unavailable. */}
          {GROUPS.map((group) => (
            <FrameGroup key={group.label} label={t(group.label)}>
              {group.modules.map((m) => {
                const Glyph = m.icon;
                const body = <FrameItemBody icon={<Glyph />} label={t(m.label)} collapsed={collapsed} />;
                if (!allowed.has(m.needs)) {
                  return (
                    <span key={m.to} className={FRAME_ITEM} aria-disabled="true" title={t("nav.noPermission")}>
                      {body}
                    </span>
                  );
                }
                const current = m.to === "/" ? path === "/" : path.startsWith(m.to);
                return (
                  <Link
                    key={m.to}
                    to={m.to}
                    className={FRAME_ITEM}
                    aria-current={current ? "page" : undefined}
                    title={collapsed ? t(m.label) : undefined}
                  >
                    {body}
                  </Link>
                );
              })}
            </FrameGroup>
          ))}
        </FrameNav>
      }
    >
      <main className="wk-scroll min-h-0 flex-1 overflow-auto" lang={locale}>
        <FrameUtilitiesProvider value={<Utilities name={me.data.user?.name ?? ""} email={me.data.user?.email ?? ""} />}>
          <DashboardPage>
            <StepUpProvider>
              <Suspense fallback={<Loading />}>
                <Outlet />
              </Suspense>
            </StepUpProvider>
          </DashboardPage>
        </FrameUtilitiesProvider>
      </main>
    </DashboardFrame>
  );
}

import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { AdminPermission } from "@wakeel/contracts";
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
import { useSyncExternalStore } from "react";
import { api, isCode } from "../api/client";
import { useMe } from "../api/queries";
import { ENDONYM, LOCALES, type Locale, type MessageKey, useLocale, useT } from "../i18n";
import { ErrorState, Loading } from "./States";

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
 * The operator's menu (Eyad, 2026-12-13), the same menu as the Studio's: who is signed in, account
 * security (two-step verification lives in the Studio), the way back to the Studio, the theme and
 * the language, and sign out last.
 */
function AccountMenu({
  name,
  email,
  role,
  collapsed,
}: {
  name: string;
  email: string;
  role: string | null;
  collapsed: boolean;
}) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [theme, toggleTheme] = useTheme();
  return (
    <FrameAccountMenu
      label={t("app.menu")}
      name={name}
      email={email}
      meta={role ?? undefined}
      collapsed={collapsed}
      entries={[
        { key: "security", label: t("app.security"), icon: <LockKeyhole />, href: STUDIO_ACCOUNT },
        { key: "studio", label: t("app.openStudio"), icon: <ArrowUpRight className="wk-flip-rtl" />, href: "/" },
      ]}
      choices={[
        {
          key: "theme",
          label: t("app.theme"),
          value: theme,
          onChange: (next) => {
            if (next !== theme) toggleTheme();
          },
          options: [
            { value: "light", label: <Sun aria-hidden="true" />, title: t("app.light") },
            { value: "dark", label: <Moon aria-hidden="true" />, title: t("app.dark") },
          ],
        },
        {
          key: "language",
          label: t("app.language"),
          value: locale,
          onChange: (next) => setLocale(next as Locale),
          options: LOCALES.map((l) => ({ value: l, label: ENDONYM[l], lang: l })),
        },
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
  );
}

export function Shell() {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe();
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
          footer={
            <AccountMenu
              name={me.data.user?.name ?? ""}
              email={me.data.user?.email ?? ""}
              role={me.data.roleName}
              collapsed={collapsed}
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
        <DashboardPage>
          <Outlet />
        </DashboardPage>
      </main>
    </DashboardFrame>
  );
}

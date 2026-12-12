import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { AdminPermission } from "@wakeel/contracts";
import {
  Button,
  Card,
  DashboardFrame,
  DashboardPage,
  FRAME_CARD,
  FRAME_ITEM,
  FrameGroup,
  FrameItemBody,
  FrameNav,
  Monogram,
  useTheme,
} from "@wakeel/ui";
import {
  ArrowUpRight,
  Building2,
  CreditCard,
  Gauge,
  Languages,
  type LucideIcon,
  Moon,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Tags,
  Users,
} from "lucide-react";
import { isCode } from "../api/client";
import { useMe } from "../api/queries";
import { ENDONYM, LOCALES, type MessageKey, useLocale, useT } from "../i18n";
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

/** The two controls every operator has: the theme, and the other language, named in itself. */
function Preferences() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const [theme, toggleTheme] = useTheme();
  const other = LOCALES.find((l) => l !== locale) ?? locale;
  return (
    <>
      <button type="button" className={FRAME_ITEM} onClick={toggleTheme}>
        <FrameItemBody
          icon={theme === "dark" ? <Sun /> : <Moon />}
          label={theme === "dark" ? t("app.lightTheme") : t("app.darkTheme")}
        />
      </button>
      <button type="button" className={FRAME_ITEM} lang={other} onClick={() => setLocale(other)}>
        <FrameItemBody icon={<Languages />} label={ENDONYM[other]} />
      </button>
    </>
  );
}

export function Shell() {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe();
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

  const person = me.data.user?.name || me.data.user?.email || "";
  return (
    <DashboardFrame
      nav={
        <FrameNav
          label={t("app.name")}
          brand={
            <>
              <img src={BRAND.logo.mark} alt="" className="size-tile-sm object-contain" />
              <span className="truncate" dir="auto">
                {t("app.name")}
              </span>
            </>
          }
          footer={
            <>
              <Preferences />
              <a className={FRAME_ITEM} href="/">
                <FrameItemBody icon={<ArrowUpRight className="wk-flip-rtl" />} label={t("app.openStudio")} />
              </a>
              <div className={`${FRAME_CARD} wk-frame-card--quiet`}>
                <Monogram name={person} shape="round" />
                <span className="wk-frame-card__text">
                  <span className="wk-frame-card__title" dir="auto">
                    {person}
                  </span>
                  {me.data.roleName === null ? null : (
                    <span className="wk-frame-card__meta" dir="auto">
                      {me.data.roleName}
                    </span>
                  )}
                </span>
              </div>
            </>
          }
        >
          {/* `aria-current="page"` is what tells a screen reader where it is; the notch is the
              visual half of the same fact. A module the role lacks stays listed, unavailable. */}
          {GROUPS.map((group) => (
            <FrameGroup key={group.label} label={t(group.label)}>
              {group.modules.map((m) => {
                const Glyph = m.icon;
                const body = <FrameItemBody icon={<Glyph />} label={t(m.label)} />;
                if (!allowed.has(m.needs)) {
                  return (
                    <span key={m.to} className={FRAME_ITEM} aria-disabled="true" title={t("nav.noPermission")}>
                      {body}
                    </span>
                  );
                }
                const current = m.to === "/" ? path === "/" : path.startsWith(m.to);
                return (
                  <Link key={m.to} to={m.to} className={FRAME_ITEM} aria-current={current ? "page" : undefined}>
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

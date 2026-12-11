import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import type { AdminPermission } from "@wakeel/contracts";
import { Button, ThemeToggle } from "@wakeel/ui";
import { isCode } from "../api/client";
import { useMe } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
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
  /** The permission the server requires for this module's first request. */
  needs: AdminPermission;
}

const MODULES: readonly Module[] = [
  { to: "/", label: "nav.overview", needs: "overview.read" },
  { to: "/users", label: "nav.users", needs: "users.read" },
  { to: "/workspaces", label: "nav.workspaces", needs: "workspaces.read" },
  { to: "/subscriptions", label: "nav.subscriptions", needs: "subscriptions.read" },
  { to: "/plans", label: "nav.plans", needs: "plans.read" },
  { to: "/integrations", label: "nav.integrations", needs: "integrations.read" },
  { to: "/admins", label: "nav.admins", needs: "admins.read" },
  { to: "/audit", label: "nav.audit", needs: "audit.read" },
  { to: "/settings", label: "nav.settings", needs: "settings.read" },
];

/** Where a person goes to fix the two things that can block them. */
const STUDIO_ACCOUNT = "/account/security";
const STUDIO_SIGN_IN = "/sign-in";

function Blocked({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <main className="bo-main" style={{ maxWidth: "48rem" }}>
      <div className="bo-tile" role="alert">
        <h1 className="text-heading font-semibold" dir="auto">
          {title}
        </h1>
        <p className="text-body text-secondary" dir="auto">
          {body}
        </p>
        {action === undefined ? null : (
          <div className="pt-2">
            <Button type="button" variant="primary" onClick={() => window.location.assign(action.href)}>
              {action.label}
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}

export function Shell() {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe();
  const path = useRouterState({ select: (s) => s.location.pathname });

  if (me.isPending) {
    return (
      <main className="bo-main">
        <Loading />
      </main>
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
      <main className="bo-main">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </main>
    );
  }

  const allowed = new Set(me.data.permissions);

  return (
    <div className="bo-shell">
      <aside className="bo-sidebar">
        <div className="flex flex-col gap-1">
          <span className="text-body font-semibold" dir="auto">
            {t("app.name")}
          </span>
          {me.data.roleName === null ? null : (
            <span className="text-micro text-secondary" dir="auto">
              {t("app.role", { role: me.data.roleName })}
            </span>
          )}
        </div>

        {/* `aria-current="page"` is what tells a screen reader where it is; the highlight is the
            visual half of the same fact. */}
        <nav className="bo-nav" aria-label={t("app.name")}>
          {MODULES.map((m) => {
            const can = allowed.has(m.needs);
            const current = m.to === "/" ? path === "/" : path.startsWith(m.to);
            if (!can) {
              return (
                <span key={m.to} className="bo-nav-link" aria-disabled="true" title={t("nav.noPermission")} dir="auto">
                  {t(m.label)}
                </span>
              );
            }
            return (
              <Link key={m.to} to={m.to} className="bo-nav-link" aria-current={current ? "page" : undefined} dir="auto">
                {t(m.label)}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3">
          {/* The shared control: one theme contract and one storage key across both applications. */}
          <ThemeToggle labels={{ toLight: t("app.themeLight"), toDark: t("app.themeDark") }} />
          <LanguageSwitcher />
          <a className="bo-nav-link" href="/" dir="auto">
            {t("app.openStudio")}
          </a>
        </div>
      </aside>

      <main className="bo-main" lang={locale}>
        <Outlet />
      </main>
    </div>
  );
}

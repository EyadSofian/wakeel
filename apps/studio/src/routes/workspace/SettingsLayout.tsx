import { Link } from "@tanstack/react-router";
import {
  CreditCard,
  KeyRound,
  type LucideIcon,
  PlugZap,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { useWorkspace } from "../../api/queries";
import { type MessageKey, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";

export type SettingsTab = "general" | "members" | "api-keys" | "models" | "integrations" | "billing" | "audit";

interface SettingsRow {
  id: SettingsTab;
  icon: LucideIcon;
  /** Shown to a member who holds any of these; without it, to everyone. */
  needs?: readonly string[];
}

const GROUPS: { id: "workspace" | "connections" | "security"; rows: SettingsRow[] }[] = [
  {
    id: "workspace",
    rows: [
      { id: "general", icon: SlidersHorizontal },
      { id: "members", icon: Users },
      { id: "billing", icon: CreditCard },
    ],
  },
  {
    id: "connections",
    rows: [
      { id: "integrations", icon: PlugZap, needs: ["integration.read", "inbox.manage_channels"] },
      { id: "models", icon: Sparkles },
      { id: "api-keys", icon: KeyRound },
    ],
  },
  { id: "security", rows: [{ id: "audit", icon: ScrollText, needs: ["audit.read"] }] },
];

/**
 * Workspace settings (design system §5.13, ADR-140): the pages by group in a column of their own,
 * and the open one beside it under its own title. The rows are links, so each page has its own
 * address and the browser's back button works. Audit log shows only to people who may read it
 * (ADR-099 §5).
 */
export function SettingsLayout({
  workspaceId,
  tab,
  actions,
  children,
}: {
  workspaceId: string;
  tab: SettingsTab;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const s = useSettingsT();
  const permissions = useWorkspace(workspaceId).data?.permissions ?? [];
  const groups = GROUPS.map((g) => ({
    ...g,
    rows: g.rows.filter((r) => r.id === tab || !r.needs || r.needs.some((p) => permissions.includes(p))),
  })).filter((g) => g.rows.length > 0);
  return (
    <AppShell bar={false} active="Settings" workspaceId={workspaceId}>
      <Page>
        <div className="wk-settings">
          <nav aria-label={t("workspace.settings.title")} className="wk-settings__nav">
            {groups.map((g) => (
              <div key={g.id} className="wk-settings__group">
                <span className="wk-settings__label">{s(`settings.group.${g.id}`)}</span>
                {g.rows.map(({ id, icon: Icon }) => (
                  <Link
                    key={id}
                    to={`/w/$workspaceId/settings/${id}`}
                    params={{ workspaceId }}
                    aria-current={id === tab ? "page" : undefined}
                    // On a phone the pages are a strip that scrolls: the open one starts in view.
                    ref={id === tab ? (el) => el?.scrollIntoView?.({ block: "nearest", inline: "center" }) : undefined}
                    className="wk-settings__row"
                  >
                    <Icon aria-hidden="true" />
                    {s(`settings.${id}`)}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="wk-settings__body">
            <PageHeader title={s(`settings.${tab}`)} description={s(`settings.${tab}.about`)} actions={actions} />
            {children}
          </div>
        </div>
      </Page>
    </AppShell>
  );
}

/** Which sides of the workspace a member may open (ADR-136). */
export const ACCESS_LABELS = {
  all: "workspace.access.all",
  studio: "workspace.access.studio",
  desk: "workspace.access.desk",
} as const satisfies Record<string, MessageKey>;

export const ROLE_LABELS = {
  owner: "workspace.role.owner",
  admin: "workspace.role.admin",
  builder: "workspace.role.builder",
  agent: "workspace.role.agent",
  viewer: "workspace.role.viewer",
} as const satisfies Record<string, MessageKey>;

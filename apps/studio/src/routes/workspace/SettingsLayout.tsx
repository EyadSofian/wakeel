import { Link } from "@tanstack/react-router";
import { tabClasses } from "@wakeel/ui";
import type { ReactNode } from "react";
import { useWorkspace } from "../../api/queries";
import { type MessageKey, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";

export type SettingsTab = "general" | "members" | "api-keys" | "models" | "integrations" | "billing" | "audit";

const TABS: { id: SettingsTab; label: MessageKey }[] = [
  { id: "general", label: "workspace.settings.tab.general" },
  { id: "members", label: "workspace.settings.tab.members" },
  { id: "api-keys", label: "workspace.settings.tab.apiKeys" },
  { id: "models", label: "workspace.settings.tab.models" },
  { id: "integrations", label: "integrations.tab" },
  { id: "billing", label: "billing.tab" },
  { id: "audit", label: "audit.tab" },
];

/**
 * Workspace settings (design system §5.13). Tabs are links, so each has its own address and the
 * browser's back button works. Audit log shows only to people who may read it (ADR-099 §5).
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
  const permissions = useWorkspace(workspaceId).data?.permissions ?? [];
  const canAudit = permissions.includes("audit.read");
  const canReadIntegrations = permissions.includes("integration.read");
  return (
    <AppShell bar={false} active="Settings" workspaceId={workspaceId}>
      <Page>
        <div className="flex flex-col gap-6">
          <PageHeader
            title={t("workspace.settings.title")}
            description={t("workspace.settings.description")}
            actions={actions}
          />
          <nav aria-label={t("workspace.settings.title")} className="flex gap-7 border-b border-hairline">
            {TABS.filter(
              (item) =>
                item.id === tab ||
                ((item.id !== "audit" || canAudit) && (item.id !== "integrations" || canReadIntegrations)),
            ).map((item) => (
              <Link
                key={item.id}
                to={`/w/$workspaceId/settings/${item.id}`}
                params={{ workspaceId }}
                aria-current={item.id === tab ? "page" : undefined}
                className={tabClasses(item.id === tab)}
              >
                {t(item.label)}
              </Link>
            ))}
          </nav>
        </div>
        {children}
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

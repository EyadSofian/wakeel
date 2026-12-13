import { Link } from "@tanstack/react-router";
import { tabClasses } from "@wakeel/ui";
import type { ReactNode } from "react";
import { useWorkspace } from "../../api/queries";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";

export type SettingsTab = "general" | "members" | "api-keys" | "models" | "audit";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "members", label: "Members" },
  { id: "api-keys", label: "API keys" },
  { id: "models", label: "Models" },
  { id: "audit", label: "Audit log" },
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
  const canAudit = useWorkspace(workspaceId).data?.permissions.includes("audit.read") ?? false;
  return (
    <AppShell bar={false} active="Settings" workspaceId={workspaceId}>
      <Page>
        <div className="flex flex-col gap-6">
          <PageHeader
            title="Settings"
            description="The workspace's name, who can work in it, the keys that call its API, and the models its bots use."
            actions={actions}
          />
          <nav aria-label="Settings" className="flex gap-7 border-b border-hairline">
            {TABS.filter((t) => t.id !== "audit" || canAudit || tab === "audit").map((t) => (
              <Link
                key={t.id}
                to={`/w/$workspaceId/settings/${t.id}`}
                params={{ workspaceId }}
                aria-current={t.id === tab ? "page" : undefined}
                className={tabClasses(t.id === tab)}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>
        {children}
      </Page>
    </AppShell>
  );
}

export const ROLE_LABELS = { owner: "Owner", admin: "Admin", builder: "Builder", viewer: "Viewer" } as const;

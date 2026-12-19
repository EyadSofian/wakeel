import {
  ArrowLeft,
  BookOpenText,
  Bot,
  Cable,
  ChartLine,
  Handshake,
  History,
  Inbox,
  LayoutGrid,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  MessagesSquare,
  PencilRuler,
  PlugZap,
  Settings,
  SlidersHorizontal,
  SquareKanban,
  Table,
  Users,
  UsersRound,
} from "lucide-react";
import type { MessageKey } from "../i18n";

/** Every page the column can link to. */
export type NavTo =
  | "/w/$workspaceId"
  | "/w/$workspaceId/b/$botId"
  | "/w/$workspaceId/b/$botId/runs"
  | "/w/$workspaceId/b/$botId/versions"
  | "/w/$workspaceId/b/$botId/settings"
  | "/w/$workspaceId/b/$botId/knowledge"
  | "/w/$workspaceId/b/$botId/tables"
  | "/w/$workspaceId/b/$botId/connections"
  | "/w/$workspaceId/b/$botId/web-chat"
  | "/w/$workspaceId/inbox"
  | "/w/$workspaceId/contacts"
  | "/w/$workspaceId/channels"
  | "/w/$workspaceId/deals"
  | "/w/$workspaceId/tasks"
  | "/w/$workspaceId/pipelines"
  | "/w/$workspaceId/agency"
  | "/w/$workspaceId/usage"
  | "/w/$workspaceId/settings/members"
  | "/w/$workspaceId/settings/general";

export interface NavRow {
  labelKey: MessageKey;
  icon: LucideIcon;
  to: NavTo;
  /** The way back out of the open agent. */
  back?: boolean;
  /** The open agent itself: drawn with the agent's own name. */
  agent?: boolean;
  /** Pages of this row, shown under it while it is open (ADR-125: Web chat). */
  children?: NavChild[];
}

export interface NavChild {
  labelKey: MessageKey;
  tab: "identity" | "appearance" | "popups" | "deploy";
}

export interface NavGroup {
  labelKey?: MessageKey;
  rows: NavRow[];
}

/**
 * ADR-125: the column shows one level at a time. In the workspace: Agents and Inbox, then the
 * customers, sales and workspace groups. With an agent open: the way back, the agent, then what
 * building, going live and watching it need, and its settings last. No group holds more than four
 * rows, so the column reads at a glance.
 */
export function navGroups({ inAgent, agencyMissing }: { inAgent: boolean; agencyMissing: boolean }): NavGroup[] {
  if (inAgent) {
    return [
      {
        rows: [
          { labelKey: "workspace.nav.allAgents", icon: ArrowLeft, to: "/w/$workspaceId", back: true },
          { labelKey: "workspace.nav.agentFallback", icon: PencilRuler, to: "/w/$workspaceId/b/$botId", agent: true },
        ],
      },
      {
        labelKey: "workspace.nav.build",
        rows: [
          { labelKey: "workspace.nav.knowledge", icon: BookOpenText, to: "/w/$workspaceId/b/$botId/knowledge" },
          { labelKey: "workspace.nav.tables", icon: Table, to: "/w/$workspaceId/b/$botId/tables" },
          { labelKey: "workspace.nav.integrations", icon: PlugZap, to: "/w/$workspaceId/b/$botId/connections" },
        ],
      },
      {
        labelKey: "workspace.nav.goLive",
        rows: [
          {
            labelKey: "webChat.nav",
            icon: MessageSquareText,
            to: "/w/$workspaceId/b/$botId/web-chat",
            children: [
              { labelKey: "webChat.nav.identity", tab: "identity" },
              { labelKey: "webChat.nav.appearance", tab: "appearance" },
              { labelKey: "webChat.nav.popups", tab: "popups" },
              { labelKey: "webChat.nav.deploy", tab: "deploy" },
            ],
          },
          { labelKey: "versions.title", icon: History, to: "/w/$workspaceId/b/$botId/versions" },
        ],
      },
      {
        labelKey: "workspace.nav.watch",
        rows: [{ labelKey: "conversations.title", icon: MessagesSquare, to: "/w/$workspaceId/b/$botId/runs" }],
      },
      {
        rows: [{ labelKey: "agentSettings.title", icon: SlidersHorizontal, to: "/w/$workspaceId/b/$botId/settings" }],
      },
    ];
  }
  const workspace: NavRow[] = [
    { labelKey: "usage.title", icon: ChartLine, to: "/w/$workspaceId/usage" },
    { labelKey: "workspace.nav.team", icon: Users, to: "/w/$workspaceId/settings/members" },
    { labelKey: "workspace.nav.workspaces", icon: LayoutGrid, to: "/w/$workspaceId/agency" },
    { labelKey: "workspace.settings.title", icon: Settings, to: "/w/$workspaceId/settings/general" },
  ];
  return [
    {
      rows: [
        { labelKey: "workspace.nav.agents", icon: Bot, to: "/w/$workspaceId" },
        { labelKey: "inbox.nav.inbox", icon: Inbox, to: "/w/$workspaceId/inbox" },
      ],
    },
    {
      labelKey: "workspace.nav.customers",
      rows: [
        { labelKey: "inbox.nav.contacts", icon: UsersRound, to: "/w/$workspaceId/contacts" },
        { labelKey: "inbox.nav.channels", icon: Cable, to: "/w/$workspaceId/channels" },
      ],
    },
    {
      labelKey: "workspace.nav.sales",
      rows: [
        { labelKey: "crm.nav.deals", icon: Handshake, to: "/w/$workspaceId/deals" },
        { labelKey: "crm.nav.tasks", icon: ListChecks, to: "/w/$workspaceId/tasks" },
        { labelKey: "crm.nav.pipelines", icon: SquareKanban, to: "/w/$workspaceId/pipelines" },
      ],
    },
    {
      labelKey: "workspace.nav.workspace",
      rows: workspace.filter((r) => r.to !== "/w/$workspaceId/agency" || !agencyMissing),
    },
  ];
}

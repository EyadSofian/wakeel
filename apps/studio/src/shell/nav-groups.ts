import {
  ArrowLeft,
  BookOpenText,
  Bot,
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
  Table,
  Ticket,
  TrendingUp,
  UserRound,
  Users,
  Workflow,
} from "lucide-react";
import type { MessageKey } from "../i18n";
import type { Side } from "./sides";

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
  | "/w/$workspaceId/deals"
  | "/w/$workspaceId/tasks"
  | "/w/$workspaceId/tickets"
  | "/w/$workspaceId/pipelines"
  | "/w/$workspaceId/agency"
  | "/w/$workspaceId/usage"
  | "/w/$workspaceId/settings/members"
  | "/w/$workspaceId/settings/integrations"
  | "/w/$workspaceId/settings/general";

export interface NavRow {
  labelKey: MessageKey;
  icon: LucideIcon;
  to: NavTo;
  /** The way back out of the open agent. */
  back?: boolean;
  /** The open agent itself: drawn with the agent's own name. */
  agent?: boolean;
  /** The permissions the page is for; with none of them the row is left out rather than linked to a refusal. */
  needs?: readonly string[];
  /** In a phone's bar (ADR-141), under a shorter name where its own is too long; the rest are in the whole column. */
  phone?: true | MessageKey;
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
 * ADR-125: the column shows one level at a time, and ADR-135 one side at a time. Studio (`build`):
 * the agents. Desk (`serve`): the customers' work, then its setup. Both end with what they share:
 * the integrations, the team and the settings. With an agent open: the way back, the agent, then what
 * building, going live and watching it need, and its settings last. No group holds more than four
 * rows, so the column reads at a glance.
 *
 * `permissions` is what the member holds, or undefined while it is not known yet: everything shows
 * until then, so an owner's column does not grow row by row. The API decides either way.
 */
export function navGroups({
  side,
  inAgent,
  agencyMissing,
  permissions,
}: {
  side: Side;
  inAgent: boolean;
  agencyMissing: boolean;
  permissions?: readonly string[] | undefined;
}): NavGroup[] {
  if (inAgent) {
    return [
      {
        rows: [
          { labelKey: "workspace.nav.allAgents", icon: ArrowLeft, to: "/w/$workspaceId", back: true, phone: true },
          {
            labelKey: "workspace.nav.agentFallback",
            icon: PencilRuler,
            to: "/w/$workspaceId/b/$botId",
            agent: true,
            phone: "workspace.nav.build",
          },
        ],
      },
      {
        labelKey: "workspace.nav.build",
        rows: [
          {
            labelKey: "workspace.nav.knowledge",
            icon: BookOpenText,
            to: "/w/$workspaceId/b/$botId/knowledge",
            phone: true,
          },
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
        rows: [
          {
            labelKey: "conversations.title",
            icon: MessagesSquare,
            to: "/w/$workspaceId/b/$botId/runs",
            phone: "workspace.nav.watch",
          },
        ],
      },
      {
        rows: [{ labelKey: "agentSettings.title", icon: SlidersHorizontal, to: "/w/$workspaceId/b/$botId/settings" }],
      },
    ];
  }
  const allowed = (row: NavRow) => !row.needs || !permissions || row.needs.some((p) => permissions.includes(p));
  const groups = side === "serve" ? serveGroups() : buildGroups(agencyMissing);
  return groups.map((g) => ({ ...g, rows: g.rows.filter(allowed) })).filter((g) => g.rows.length > 0);
}

/** The rows of a phone's bar, at most four: with "More" they keep the width of a thumb. */
export function phoneRows(groups: NavGroup[]): NavRow[] {
  return groups.flatMap((g) => g.rows.filter((r) => r.phone)).slice(0, 4);
}

/** What both sides end with. */
const SHARED_ROWS: NavRow[] = [
  {
    labelKey: "workspace.nav.integrations",
    icon: PlugZap,
    to: "/w/$workspaceId/settings/integrations",
    needs: ["integration.read", "inbox.manage_channels"],
    phone: true,
  },
  { labelKey: "workspace.nav.team", icon: Users, to: "/w/$workspaceId/settings/members", phone: true },
  {
    labelKey: "workspace.settings.title",
    icon: Settings,
    to: "/w/$workspaceId/settings/general",
    needs: ["workspace.update"],
  },
];

function buildGroups(agencyMissing: boolean): NavGroup[] {
  const agencies: NavRow = { labelKey: "workspace.nav.workspaces", icon: LayoutGrid, to: "/w/$workspaceId/agency" };
  return [
    {
      rows: [
        { labelKey: "workspace.nav.agents", icon: Bot, to: "/w/$workspaceId", phone: true },
        { labelKey: "usage.title", icon: TrendingUp, to: "/w/$workspaceId/usage", needs: ["usage.read"], phone: true },
      ],
    },
    {
      labelKey: "workspace.nav.workspace",
      rows: [...(agencyMissing ? [] : [agencies]), ...SHARED_ROWS],
    },
  ];
}

function serveGroups(): NavGroup[] {
  return [
    {
      rows: [
        { labelKey: "inbox.nav.inbox", icon: Inbox, to: "/w/$workspaceId/inbox", phone: true },
        {
          labelKey: "inbox.nav.tickets",
          icon: Ticket,
          to: "/w/$workspaceId/tickets",
          needs: ["ticket.read"],
          phone: true,
        },
        { labelKey: "crm.nav.tasks", icon: ListChecks, to: "/w/$workspaceId/tasks", phone: true },
        { labelKey: "inbox.nav.contacts", icon: UserRound, to: "/w/$workspaceId/contacts", phone: true },
      ],
    },
    {
      labelKey: "workspace.nav.sales",
      rows: [
        { labelKey: "crm.nav.deals", icon: Handshake, to: "/w/$workspaceId/deals", needs: ["crm.read"] },
        { labelKey: "crm.nav.pipelines", icon: Workflow, to: "/w/$workspaceId/pipelines", needs: ["crm.configure"] },
      ],
    },
    {
      labelKey: "workspace.nav.workspace",
      rows: [...SHARED_ROWS],
    },
  ];
}

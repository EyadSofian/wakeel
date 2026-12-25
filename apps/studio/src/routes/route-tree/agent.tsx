// One agent's routes: Build, Test, Runs, Versions, Settings, Knowledge, Tables and Connections.
import { createRoute, useNavigate, useParams } from "@tanstack/react-router";
import { z } from "zod";
import { RequireSession } from "../../shell/RequireSession";
import type { ConnectionTab } from "../connections/ConnectionDetail";
import {
  AgentLayout,
  AgentSettings,
  BuildScreen,
  ConnectionDetail,
  ConnectionsScreen,
  KnowledgeScreen,
  RunsScreen,
  TablesScreen,
  TestScreen,
  VersionsScreen,
  WebChatScreen,
} from "./screens";
import { workspaceRoute } from "./workspace";

/** One agent: loads its draft once for Build, Test and Runs (AgentLayout, ADR-079). */
export const botRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/b/$botId",
  component: function BotRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <RequireSession>{() => <AgentLayout key={botId} workspaceId={workspaceId} botId={botId} />}</RequireSession>;
  },
});

export const buildRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/",
  component: function BuildRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <BuildScreen workspaceId={workspaceId} botId={botId} />;
  },
});

export const testRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/test",
  component: function TestRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <TestScreen workspaceId={workspaceId} botId={botId} />;
  },
});

/** Conversations (ADR-099 §5): live threads by default, or every answer with `?view=runs`. */
export const runsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/runs",
  // A conversation id that is not one opens the list, not an error.
  validateSearch: z.object({
    view: z.enum(["conversations", "runs"]).optional(),
    conversation: z
      .string()
      .regex(/^conv_[0-9a-hjkmnp-tv-z]{26}$/)
      .optional()
      .catch(undefined),
  }),
  component: function RunsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    const { view, conversation } = runsRoute.useSearch();
    const navigate = useNavigate();
    return (
      <RunsScreen
        workspaceId={workspaceId}
        botId={botId}
        view={view ?? "conversations"}
        conversationId={conversation}
        onOpenConversation={(id) =>
          void navigate({
            to: "/w/$workspaceId/b/$botId/runs",
            params: { workspaceId, botId },
            search: { ...(view ? { view } : {}), ...(id ? { conversation: id } : {}) },
          })
        }
      />
    );
  },
});

/** The agent's published versions: history, roll back, restore (ADR-099 §1). */
export const versionsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/versions",
  component: function VersionsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <VersionsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

/** The agent's secrets per environment, and export and import (ADR-099 §2–3). */
export const agentSettingsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/settings",
  component: function AgentSettingsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <AgentSettings workspaceId={workspaceId} botId={botId} />;
  },
});

/** The agent's website chat: its look, popups and install (ADR-124 §3). */
export const webChatRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/web-chat",
  validateSearch: z.object({
    channel: z.string().optional(),
    tab: z.enum(["identity", "appearance", "popups", "deploy"]).optional(),
  }),
  component: function WebChatRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    const { channel, tab } = webChatRoute.useSearch();
    return <WebChatScreen workspaceId={workspaceId} botId={botId} channelId={channel} section={tab} />;
  },
});

export const knowledgeRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/knowledge",
  component: function KnowledgeRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <KnowledgeScreen workspaceId={workspaceId} botId={botId} />;
  },
});
export const knowledgeDetailRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/knowledge/$kbId",
  component: function KnowledgeDetailRoute() {
    const { workspaceId, botId, kbId } = knowledgeDetailRoute.useParams();
    return <KnowledgeScreen workspaceId={workspaceId} botId={botId} kbId={kbId} />;
  },
});

export const tablesRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/tables",
  component: function TablesRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <TablesScreen workspaceId={workspaceId} botId={botId} />;
  },
});
export const tableDetailRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/tables/$tableId",
  component: function TableDetailRoute() {
    const { workspaceId, botId, tableId } = tableDetailRoute.useParams();
    return <TablesScreen workspaceId={workspaceId} botId={botId} tableId={tableId} />;
  },
});

/** Connections (task 5.5, design system §5.11): the list, and one connection's tabs as addresses. */
export const botConnectionsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections",
  component: function BotConnectionsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <ConnectionsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

function ConnectionRoute({ tab }: { tab: ConnectionTab }) {
  const { workspaceId } = workspaceRoute.useParams();
  const { botId } = botRoute.useParams();
  const { connectionId } = useParams({ strict: false }) as { connectionId: string };
  return (
    <ConnectionDetail
      key={connectionId}
      workspaceId={workspaceId}
      botId={botId}
      connectionId={connectionId}
      tab={tab}
    />
  );
}
export const connectionSetupRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId",
  component: () => <ConnectionRoute tab="setup" />,
});
export const connectionDeliveriesRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId/deliveries",
  component: () => <ConnectionRoute tab="deliveries" />,
});
export const connectionTestRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId/test",
  component: () => <ConnectionRoute tab="test" />,
});

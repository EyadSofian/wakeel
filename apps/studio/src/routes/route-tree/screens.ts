// Every screen as a lazily loaded route component, and the idle-time preload of the workspace's screens.
import { lazyRouteComponent } from "@tanstack/react-router";

/*
 * Every screen loads with its route. ADR-066 split off everything behind sign-in; ADR-102 §2 splits
 * the authentication screens too. They used to stay in the entry, which saved an anonymous visitor
 * one round trip and charged every signed-in reload for six screens and a select menu it never
 * shows. The first screen of every visit now costs the entry plus one route chunk.
 */
export const SignIn = lazyRouteComponent(() => import("../auth/SignIn"), "SignIn");
export const SignUp = lazyRouteComponent(() => import("../auth/SignIn"), "SignUp");
export const ForgotPassword = lazyRouteComponent(() => import("../auth/PasswordRecovery"), "ForgotPassword");
export const ResetPassword = lazyRouteComponent(() => import("../auth/PasswordRecovery"), "ResetPassword");
export const VerifyEmail = lazyRouteComponent(() => import("../auth/VerifyEmail"), "VerifyEmail");
export const NewWorkspace = lazyRouteComponent(() => import("../auth/NewWorkspace"), "NewWorkspace");
export const AcceptInvite = lazyRouteComponent(() => import("../auth/AcceptInvite"), "AcceptInvite");
export const BillingWelcome = lazyRouteComponent(() => import("../billing/BillingWelcome"), "BillingWelcome");
export const AgentLayout = lazyRouteComponent(() => import("../../agents/AgentLayout"), "AgentLayout");
export const AgentsHome = lazyRouteComponent(() => import("../../agents/AgentsHome"), "AgentsHome");
export const BuildScreen = lazyRouteComponent(() => import("../../agents/BuildScreen"), "BuildScreen");
export const CreateAgent = lazyRouteComponent(() => import("../../agents/CreateAgent"), "CreateAgent");
export const RunsScreen = lazyRouteComponent(() => import("../../agents/RunsScreen"), "RunsScreen");
export const TestScreen = lazyRouteComponent(() => import("../../agents/TestScreen"), "TestScreen");
export const AgentSettings = lazyRouteComponent(() => import("../../agents/AgentSettings"), "AgentSettings");
export const VersionsScreen = lazyRouteComponent(() => import("../../agents/VersionsScreen"), "VersionsScreen");
export const ConnectionDetail = lazyRouteComponent(() => import("../connections/ConnectionDetail"), "ConnectionDetail");
export const ConnectionsScreen = lazyRouteComponent(
  () => import("../connections/ConnectionsScreen"),
  "ConnectionsScreen",
);
export const InboxScreen = lazyRouteComponent(() => import("../inbox/InboxScreen"), "InboxScreen");
export const ContactsScreen = lazyRouteComponent(() => import("../inbox/ContactsScreen"), "ContactsScreen");
export const DealsScreen = lazyRouteComponent(() => import("../crm/DealsScreen"), "DealsScreen");
export const TicketsScreen = lazyRouteComponent(() => import("../tickets/TicketsScreen"), "TicketsScreen");
export const TasksScreen = lazyRouteComponent(() => import("../crm/TasksScreen"), "TasksScreen");
export const PipelinesScreen = lazyRouteComponent(() => import("../crm/PipelinesScreen"), "PipelinesScreen");
export const WebChatScreen = lazyRouteComponent(() => import("../web-chat/WebChatScreen"), "WebChatScreen");
export const ChannelsScreen = lazyRouteComponent(() => import("../inbox/ChannelsScreen"), "ChannelsScreen");
export const AgencyScreen = lazyRouteComponent(() => import("../agency/AgencyScreen"), "AgencyScreen");
export const KnowledgeScreen = lazyRouteComponent(() => import("../knowledge/KnowledgeScreen"), "KnowledgeScreen");
export const Integrations = lazyRouteComponent(() => import("../workspace/Integrations"), "Integrations");
export const ModelsSettings = lazyRouteComponent(() => import("../settings/models/ModelsSettings"), "ModelsSettings");
export const TablesScreen = lazyRouteComponent(() => import("../tables/TablesScreen"), "TablesScreen");
export const AuditLog = lazyRouteComponent(() => import("../workspace/AuditLog"), "AuditLog");
export const Billing = lazyRouteComponent(() => import("../workspace/Billing"), "Billing");
export const UsageScreen = lazyRouteComponent(() => import("../workspace/UsageScreen"), "UsageScreen");
export const ApiKeys = lazyRouteComponent(() => import("../workspace/ApiKeys"), "ApiKeys");
export const General = lazyRouteComponent(() => import("../workspace/General"), "General");
export const Members = lazyRouteComponent(() => import("../workspace/Members"), "Members");
// Its QR encoder is needed only while enrolling two-step verification (ADR-102 §2).
export const SecurityScreen = lazyRouteComponent(() => import("../account/SecurityScreen"), "SecurityScreen");

/**
 * Every workspace screen's code, fetched in the browser's idle time once the frame is up (ADR-092),
 * so moving between pages never waits on the network and never suspends to a blank area.
 */
export function preloadScreens(): void {
  for (const screen of [
    InboxScreen,
    ContactsScreen,
    ChannelsScreen,
    AgentLayout,
    AgentsHome,
    BuildScreen,
    CreateAgent,
    RunsScreen,
    TestScreen,
    VersionsScreen,
    AgentSettings,
    ConnectionDetail,
    ConnectionsScreen,
    AgencyScreen,
    KnowledgeScreen,
    ModelsSettings,
    TablesScreen,
    ApiKeys,
    AuditLog,
    Billing,
    UsageScreen,
    General,
    Members,
  ])
    void screen.preload?.();
}

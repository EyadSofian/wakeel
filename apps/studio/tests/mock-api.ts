import type { Page, Route } from "@playwright/test";
import type {
  ApiKeyResponse,
  BotManifest,
  BotResponse,
  BridgeDelivery,
  InvitationResponse,
  MemberResponse,
  Problem,
  SessionResponse,
  StudioConnection,
  Workflow,
  WorkspaceResponse,
  WorkspaceSummary,
} from "@wakeel/contracts/browser";
import { ERRORS, FALLBACK_PUBLIC_PLANS } from "@wakeel/contracts/browser";
import { SCREENSHOT_FIXTURES } from "@wakeel/testing/fixtures/rtl";
import {
  aiDraft,
  BOT,
  type CanvasFixture,
  canvasDraft,
  codeDraft,
  DRAFT_SCHEMA_VERSION,
  variablesDraft,
  workflowsDraft,
} from "./canvas-fixtures";
import { type EmulatorScenario, emulatorState, sseBody, turnEvents, turnSpans } from "./emulator-fixtures";

/**
 * The mock API layer for the screenshot review (design system §8.1): every `/v1` call is answered
 * from these fixtures, so shots are deterministic. The e2e suite talks to the real api instead.
 */
export type MockState = "default" | "empty" | "loading" | "error" | "rtl" | "signed-out";

export const WS = "ws_01m7a256m0a13warwhczsjhx9g";
const T0 = "2026-11-02T09:30:00.000Z";
const AGENCY = "agy_01m7a256m0a13warwhczsjhx9g";
const owner = "usr_01m7a256m0a13warwhczsjhx9a";

const permissions = [
  "workspace.read",
  "workspace.update",
  "workspace.delete",
  "member.read",
  "member.invite",
  "member.update_role",
  "member.remove",
  "api_key.read",
  "api_key.create",
  "api_key.revoke",
  "audit.read",
  "usage.read",
  "bot.read",
  "bot.create",
  "bot.update",
  "bot.delete",
  "bot.publish",
  "connection.read",
  "connection.manage",
  "secret.read",
  "secret.write",
  // ADR-113: the native inbox and contacts.
  "inbox.read",
  "inbox.reply",
  "inbox.assign",
  "inbox.manage_channels",
  "contact.read",
  "contact.write",
  // ADR-115: deals, pipelines and tasks.
  "crm.read",
  "crm.write",
  "crm.override",
  "crm.configure",
  "ticket.read",
  "ticket.write",
  "task.read",
  "task.write",
  "task.manage",
];

/** Connection ids the Connections screens open (task 5.5). */
export const CONN = "conn_01m7a256m0a13warwhczsjhx01";
export const CONN_DISABLED = "conn_01m7a256m0a13warwhczsjhx03";

/** Connections, keys and deliveries for the Connections screens (task 5.5). */
function connectionsData(state: MockState) {
  const rtl = state === "rtl";
  const empty = state === "empty";
  const base = {
    botId: BOT,
    target: "production" as const,
    subscribedEvents: ["message.created", "handoff.requested", "conversation.ended", "turn.completed"],
    createdAt: T0,
  };
  const connections: StudioConnection[] = [
    {
      ...base,
      id: CONN,
      name: rtl ? "محوّل Chatwoot الرئيسي" : "Chatwoot",
      status: "active",
      webhookUrl: empty ? null : "https://bridge.oasis.example/wakeel/webhook",
      signingSecrets: empty ? [{ last4: "Q7mN" }] : [{ last4: "Q7mN" }, { last4: "c2Xe" }],
      consecutiveDead: 0,
      lastDelivery: empty ? null : { status: "delivered", at: "2026-11-13T18:31:00.000Z" },
    },
    {
      ...base,
      id: "conn_01m7a256m0a13warwhczsjhx02",
      name: rtl ? "واتساب فرع المعادي" : "WhatsApp staging",
      target: "draft",
      status: "paused",
      webhookUrl: "https://staging.oasis.example/hooks/wakeel-whatsapp-with-a-long-path",
      signingSecrets: [{ last4: "k9Pw" }],
      consecutiveDead: 0,
      lastDelivery: { status: "failed", at: "2026-11-12T10:05:00.000Z" },
    },
    {
      ...base,
      id: CONN_DISABLED,
      name: rtl ? `تجربة قديمة ${longToken}` : "Old n8n flow",
      status: "disabled",
      webhookUrl: "https://n8n.example.com/webhook/7f3a",
      signingSecrets: [{ last4: "Zr4t" }],
      consecutiveDead: 20,
      lastDelivery: { status: "dead", at: "2026-11-11T22:40:00.000Z" },
    },
  ];
  const keys = empty
    ? []
    : [
        {
          id: "key_01m7a256m0a13warwhczsjhx01",
          name: rtl ? "المحوّل في الإنتاج" : "Production adapter",
          prefix: "wk_bridge_8f2kq1zd",
          createdBy: owner,
          lastUsedAt: "2026-11-13T18:30:00.000Z",
          revokedAt: null,
          createdAt: T0,
        },
        {
          id: "key_01m7a256m0a13warwhczsjhx02",
          name: rtl ? "اختبار محلي" : "Local testing",
          prefix: "wk_bridge_3mv0tc8s",
          createdBy: owner,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: "2026-11-10T08:00:00.000Z",
        },
      ];
  const conv = "conv_01m7a256m0a13warwhczsjhx77";
  const deliveries: BridgeDelivery[] = empty
    ? []
    : [
        {
          eventId: "evt_01m7a256m0a13warwhczsjhx09",
          eventType: "turn.completed",
          conversationId: conv,
          seq: 9,
          status: "delivered",
          attempt: 1,
          nextAttemptAt: null,
          responseStatus: 200,
          error: null,
        },
        {
          eventId: "evt_01m7a256m0a13warwhczsjhx08",
          eventType: "message.created",
          conversationId: conv,
          seq: 8,
          status: "delivered",
          attempt: 1,
          nextAttemptAt: null,
          responseStatus: 204,
          error: null,
        },
        {
          eventId: "evt_01m7a256m0a13warwhczsjhx07",
          eventType: "handoff.requested",
          conversationId: conv,
          seq: 7,
          status: "failed",
          attempt: 3,
          nextAttemptAt: "2026-11-13T18:42:00.000Z",
          responseStatus: 503,
          error: "webhook_rejected",
        },
        {
          eventId: "evt_01m7a256m0a13warwhczsjhx06",
          eventType: "message.created",
          conversationId: conv,
          seq: 6,
          status: "dead",
          attempt: 9,
          nextAttemptAt: null,
          responseStatus: null,
          error: "fetch_failed",
        },
        {
          eventId: "evt_01m7a256m0a13warwhczsjhx05",
          eventType: "conversation.ended",
          conversationId: conv,
          seq: 5,
          status: "dead",
          attempt: 9,
          nextAttemptAt: null,
          responseStatus: 301,
          error: "webhook_redirected",
        },
      ];
  return { connections, keys, deliveries };
}

/** The fixture set's long unbroken token, in a member name, to check truncation (design system §6). */
const longToken = SCREENSHOT_FIXTURES.find((f) => f.id === "long_token")?.text.slice(-24) ?? "X7Q9X7Q9X7Q9X7Q9X7Q9X7Q9";

function data(state: MockState) {
  const rtl = state === "rtl";
  const session: SessionResponse = {
    user: {
      id: owner,
      email: "nour@oasis.example",
      name: rtl ? "نور حسن" : "Nour Hassan",
      emailVerified: true,
      locale: "en",
    },
    expiresAt: "2026-11-20T09:30:00.000Z",
    csrfToken: "mock-csrf-token-000000000000000000000000000",
  };
  const name = rtl ? "متجر الواحة" : "Oasis Store";
  const workspace: WorkspaceResponse = {
    id: WS,
    name,
    slug: "oasis",
    // One coherent workspace: the plan here, in /quota and on the Agency screen is the same.
    plan: "agency",
    region: "default",
    settings: state === "empty" ? {} : { defaultModel: "claude-sonnet-5-5", utilityModel: "claude-haiku-5-5" },
    createdAt: T0,
    updatedAt: T0,
    role: "owner",
    permissions,
  };
  const workspaces: WorkspaceSummary[] = [
    { id: WS, name, slug: "oasis", role: "owner", access: "all" },
    {
      id: "ws_01m7a256m0a13warwhczsjhx9h",
      name: rtl ? "مختبر الوكيل" : "Agency lab",
      slug: "lab",
      role: "admin",
      access: "all",
    },
  ];
  const members: MemberResponse[] = [
    {
      id: "mem_01m7a256m0a13warwhczsjhx01",
      userId: owner,
      email: session.user.email,
      name: session.user.name,
      role: "owner",
      access: "all",
      createdAt: T0,
    },
    {
      id: "mem_01m7a256m0a13warwhczsjhx02",
      userId: "usr_01m7a256m0a13warwhczsjhx02",
      email: "ahmed@oasis.example",
      name: rtl ? "محمد عبد الرحمن" : "Ahmed Hassan",
      role: "admin",
      access: "all",
      createdAt: "2026-11-04T12:00:00.000Z",
    },
    {
      id: "mem_01m7a256m0a13warwhczsjhx03",
      userId: "usr_01m7a256m0a13warwhczsjhx03",
      email: "sara@oasis.example",
      name: rtl ? "سارة Al-Mansouri" : "Sara Mansour",
      role: "builder",
      access: "studio",
      createdAt: "2026-11-06T08:15:00.000Z",
    },
    {
      id: "mem_01m7a256m0a13warwhczsjhx04",
      userId: "usr_01m7a256m0a13warwhczsjhx04",
      email: "support.lead.with.a.long.address@oasis.example",
      name: rtl ? `مُراجِع ${longToken}` : "Support lead with a long display name that needs room",
      role: "viewer",
      access: "all",
      createdAt: "2026-11-10T16:45:00.000Z",
    },
  ];
  const invitations: InvitationResponse[] = [
    {
      id: "inv_01m7a256m0a13warwhczsjhx01",
      email: "new.builder@oasis.example",
      role: "builder",
      access: "studio",
      invitedBy: owner,
      expiresAt: "2026-11-20T09:30:00.000Z",
      createdAt: "2026-11-13T09:30:00.000Z",
    },
  ];
  const apiKeys: ApiKeyResponse[] = [
    {
      id: "key_01m7a256m0a13warwhczsjhx01",
      name: rtl ? "مزامنة n8n مع Odoo" : "GitHub Actions",
      prefix: "wk_live_k3m9x2qa",
      scopes: ["workspace.read", "bot.read", "bot.update"],
      createdBy: owner,
      lastUsedAt: "2026-11-12T22:10:00.000Z",
      expiresAt: null,
      revokedAt: null,
      createdAt: "2026-11-03T10:00:00.000Z",
    },
    {
      id: "key_01m7a256m0a13warwhczsjhx02",
      name: rtl ? "تقارير Looker الأسبوعية" : "Weekly reporting",
      prefix: "wk_live_p7d2h8wn",
      scopes: ["workspace.read", "conversation.read"],
      createdBy: owner,
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: "2026-11-08T14:20:00.000Z",
    },
    {
      id: "key_01m7a256m0a13warwhczsjhx03",
      name: "Old staging key",
      prefix: "wk_live_a1b2c3d4",
      scopes: ["workspace.read"],
      createdBy: owner,
      lastUsedAt: "2026-11-01T08:00:00.000Z",
      expiresAt: null,
      revokedAt: "2026-11-05T09:00:00.000Z",
      createdAt: "2026-10-20T09:00:00.000Z",
    },
  ];
  const bot = (n: number, name: string, published: boolean, updatedAt: string): BotResponse => ({
    id: n === 1 ? BOT : `bot_01m7a256m0a13warwhczsjhx0${n}`,
    name,
    slug: `bot-${n}`,
    defaultLocale: rtl ? "ar" : "en",
    publishedVersionId: published ? `ver_01m7a256m0a13warwhczsjhx0${n}` : null,
    createdAt: T0,
    updatedAt,
  });
  const bots: BotResponse[] = [
    bot(1, rtl ? "مساعد متجر الواحة" : "Store assistant", true, "2026-11-13T08:40:00.000Z"),
    bot(2, rtl ? "دعم العملاء — Arabic & English" : "Customer support", true, "2026-11-12T17:05:00.000Z"),
    bot(3, rtl ? "حجز المواعيد" : "Appointment booking", false, "2026-11-10T11:20:00.000Z"),
  ];
  return { session, workspace, workspaces, members, invitations, apiKeys, bots };
}

const internal: Problem = {
  type: "https://docs.example/errors/internal_error",
  title: "Something went wrong on our side",
  status: 500,
  code: "internal_error",
  fix: "Try again. If it continues, contact support with request id req_01m7a256m0a13warwhczsjhx9g.",
  requestId: "req_01m7a256m0a13warwhczsjhx9g",
};

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: status >= 400 ? "application/problem+json" : "application/json",
    body: JSON.stringify(body),
  });

/**
 * Answers `/v1/*` for `state`. Session and the switcher always load, so the frame is real. `canvas`
 * picks the draft the bot canvas opens; autosave PUTs succeed with the next revision.
 */
export async function mockApi(
  page: Page,
  state: MockState,
  canvas: CanvasFixture | "variables" | "workflows" | "code" | "code-empty" | "ai" = "typical",
  emulator: EmulatorScenario = "conversation",
  options: { integrations?: boolean } = {},
): Promise<void> {
  let turns = 0;
  const d = data(state);
  if (options.integrations) {
    d.workspace.permissions = [...d.workspace.permissions, "integration.read", "integration.manage"];
  }
  const draft =
    canvas === "variables"
      ? variablesDraft(state === "rtl" ? "rtl" : state === "empty" ? "empty" : "default")
      : canvas === "workflows"
        ? workflowsDraft(state === "rtl")
        : canvas === "code" || canvas === "code-empty"
          ? codeDraft(state === "rtl", canvas === "code-empty")
          : canvas === "ai"
            ? aiDraft(state === "rtl")
            : canvasDraft(state === "rtl" && canvas === "typical" ? "rtl" : canvas);
  let rev = 3;
  const rtl = state === "rtl";
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/v1/auth/session") {
      return state === "signed-out"
        ? json(route, 401, {
            ...internal,
            status: 401,
            code: "unauthenticated",
            title: "You are not signed in",
            fix: "Sign in, or send a valid API key.",
          })
        : json(route, 200, d.session);
    }
    // The review person administers the platform, so the account menu offers the Back Office.
    if (path === "/v1/admin/me")
      return json(route, 200, {
        userId: owner,
        roleKey: "owner",
        roleName: "Owner",
        permissions: ["overview.read"],
        allPermissions: ["overview.read"],
      });
    // Account security (ADR-078 §3): two-step verification is off until it is set up.
    if (path === "/v1/auth/mfa") return json(route, 200, { enabled: false });
    if (path === "/v1/auth/mfa/enrol")
      return json(route, 200, {
        totpUri: "otpauth://totp/Wakeelk:nour%40oasis.example?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Wakeelk",
        backupCodes: [
          "k7Qm2xLp9a",
          "Hc4vR8nWe2",
          "p3TzY6bKd1",
          "Wn9sE2fQh8",
          "b5LmX7cVr4",
          "Jq2dT8yNg6",
          "r6HwK3pZs9",
          "Fv8gM4tBc2",
          "y1NcQ9jLx5",
          "Ds7kP2wRm3",
        ],
      });
    // Production offers Google only (PR #221): the sign-in screens draw exactly what this returns.
    if (path === "/v1/auth/providers") return json(route, 200, { providers: ["google"] });
    // The error shots of Take a Demo and Reset your password submit and meet a real problem.
    if (path === "/v1/auth/sign-up")
      return json(route, 409, {
        ...internal,
        status: 409,
        code: "email_taken",
        title: "An account with this email already exists",
        fix: "Sign in instead, or use a different email.",
      });
    if (path === "/v1/auth/password/forgot")
      return json(route, 429, {
        ...internal,
        status: 429,
        code: "rate_limited",
        title: "Too many requests",
        fix: "Wait 60 seconds and try again.",
      });
    if (path === "/v1/auth/sign-in") {
      return json(route, 401, {
        ...internal,
        status: 401,
        code: "invalid_credentials",
        title: "The email or password is not correct",
        fix: "Check both and try again.",
      });
    }
    if (path === "/v1/workspaces") return json(route, 200, { data: d.workspaces, nextCursor: null });
    // The emulator (task 4.6): each message gets the scenario's next turn as an SSE body.
    if (path === "/v1/__mock/product.svg") {
      return route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#d9dde3"/><circle cx="160" cy="90" r="44" fill="#9aa3ae"/></svg>',
      });
    }
    const emulatorBase = `/v1/workspaces/${WS}/bots/${BOT}/emulator/`;
    if (path.startsWith(emulatorBase)) {
      const method = route.request().method();
      if (method === "POST") {
        if (emulator === "running") return; // left pending: the turn is still running
        const sent = JSON.parse(route.request().postData() ?? "{}")?.message?.text ?? "";
        const body = sseBody(turnEvents(emulator, turns, sent), turnSpans(emulator, turns));
        turns += 1;
        return route.fulfill({ status: 200, contentType: "text/event-stream", body });
      }
      if (method === "PUT") return json(route, 200, {});
      if (path.endsWith("/state")) return json(route, 200, emulatorState(Math.max(0, turns - 1)));
    }
    // Screen data: never answers while loading, fails on error, empty lists on empty.
    if (state === "loading") return; // left pending on purpose
    if (state === "error") return json(route, 500, internal);
    if (path === `/v1/workspaces/${WS}`) return json(route, 200, d.workspace);
    // The workspace's members only: an agency's team has its own path and shape (below).
    if (path === `/v1/workspaces/${WS}/members`) return json(route, 200, { data: d.members, nextCursor: null });
    if (path.endsWith("/invitations")) {
      return json(route, 200, { data: state === "empty" ? [] : d.invitations, nextCursor: null });
    }
    if (path.endsWith("/bots")) return json(route, 200, { data: state === "empty" ? [] : d.bots, nextCursor: null });
    const botBase = `/v1/workspaces/${WS}/bots/${BOT}`;
    // ADR-079: agent pages (Knowledge, Tables, Connections) load the agent's draft first.
    if (path === `${botBase}/agent`) {
      return json(route, 200, {
        botId: BOT,
        rev: 1,
        spec: {
          specVersion: 1,
          name: draft.manifest.name,
          instructions: "Answer questions about orders, shipping and returns from the knowledge base only.",
          model: { id: "gpt-6.1-terra" },
        },
        updatedAt: T0,
        publishedVersionId: null,
        issues: [],
        knowledge: [],
        model: "gpt-6.1-terra",
      });
    }
    // ADR-098 §3: the plans on sale, as the seed published them.
    if (path === "/v1/plans") return json(route, 200, { plans: FALLBACK_PUBLIC_PLANS });
    // ADR-085: the agency dashboard.
    if (path === `/v1/workspaces/${WS}/quota`) {
      return json(route, 200, {
        planKey: "agency",
        enforced: true,
        period: "2026-11",
        limits: {
          agents: null,
          workspaces: 10,
          members: 25,
          turnsPerMonth: 50000,
          storageBytes: 26843545600,
          clientWorkspaces: 10,
          membersPerClientWorkspace: 5,
          customDomains: 1,
          concurrentRuns: 25,
        },
        // The agents list has two live agents and the members list four people (empty: none yet).
        used:
          state === "empty"
            ? { agents: 0, members: 1, storageBytes: 0, turnsPerMonth: 0 }
            : { agents: 2, members: 4, storageBytes: 1048576, turnsPerMonth: 1240 },
      });
    }
    if (path === "/v1/agencies") {
      return json(route, 200, {
        data:
          state === "empty"
            ? []
            : [
                {
                  id: AGENCY,
                  name: rtl ? "وكالة النيل الرقمية" : "Nile Digital",
                  homeWorkspaceId: WS,
                  status: "active",
                  role: "owner",
                  permissions: [
                    "agency.read",
                    "agency.update",
                    "members.manage",
                    "clients.create",
                    "clients.manage",
                    "clients.open",
                    "billing.manage",
                  ],
                  createdAt: T0,
                },
              ],
      });
    }
    if (path === `/v1/agencies/${AGENCY}/clients`) {
      const client = (n: number, name: string, slug: string, status = "active") => ({
        workspaceId: `ws_01m7a256m0a13warwhczsjhx${n}`,
        clientName: name,
        slug,
        status,
        createdAt: T0,
        canOpen: true,
      });
      return json(route, 200, {
        data: [
          client(10, rtl ? "متجر الأناقة" : "Elegance Store", "elegance-store"),
          client(11, rtl ? "عيادة الشفاء" : "Shifa Clinic", "shifa-clinic"),
          client(12, rtl ? "أكاديمية المستقبل" : "Future Academy", "future-academy", "suspended"),
        ],
      });
    }
    if (path === `/v1/agencies/${AGENCY}/members`) {
      return json(route, 200, {
        data: [
          {
            id: "agm_01m7a256m0a13warwhczsjhx10",
            userId: "usr_1",
            email: "eyad@example.test",
            name: "Nour",
            role: "owner",
            clients: [],
          },
          {
            id: "agm_01m7a256m0a13warwhczsjhx11",
            userId: "usr_2",
            email: "sara@example.test",
            name: "Sara",
            role: "developer",
            clients: [{ workspaceId: "ws_01m7a256m0a13warwhczsjhx10", role: "builder" }],
          },
        ],
      });
    }
    if (path === `/v1/workspaces/${WS}/agents`) {
      return json(route, 200, {
        data: [
          {
            botId: BOT,
            name: draft.manifest.name,
            summary: "",
            model: "gpt-6.1-terra",
            knowledge: 0,
            tools: 0,
            subagents: 0,
            publishedVersionId: null,
            updatedAt: T0,
          },
        ],
      });
    }
    if (path === botBase) {
      return json(route, 200, {
        ...d.bots[0],
        name: draft.manifest.name,
        docs: [
          { kind: "manifest", docId: "manifest", rev, name: draft.manifest.name, updatedAt: T0 },
          ...draft.workflows.map((w) => ({ kind: "workflow", docId: w.id, rev, name: w.name, updatedAt: T0 })),
        ],
      });
    }
    if (path === `${botBase}/workflows` && route.request().method() === "POST") {
      // Task 2.8: the server seeds an Entry wired to an Exit; fixed ids keep shots deterministic.
      const name = (JSON.parse(route.request().postData() ?? "{}") as { name: string }).name;
      const n = draft.workflows.length + 1;
      const wf = `wf_${String(n).padStart(10, "0")}`;
      const entry = `node_${String(9000 + n).padStart(10, "0")}`;
      const exit = `node_${String(9100 + n).padStart(10, "0")}`;
      const doc = {
        id: wf,
        name,
        kind: "sub",
        inputs: [],
        outputs: [],
        variables: [],
        nodes: [
          { id: entry, name: "Entry", type: "entry" },
          { id: exit, name: "Exit", type: "exit", outputs: {} },
        ],
        edges: [
          {
            id: `edge_${String(9000 + n).padStart(10, "0")}`,
            from: { nodeId: entry, port: "next" },
            to: { nodeId: exit },
          },
        ],
        layout: { [entry]: { x: 0, y: 0 }, [exit]: { x: 360, y: 0 } },
      };
      return json(route, 201, { kind: "workflow", docId: wf, rev: 1, doc });
    }
    if (path.startsWith(`${botBase}/workflows/`) && route.request().method() === "DELETE") {
      return route.fulfill({ status: 204 });
    }
    if (path.startsWith(`${botBase}/docs/`)) {
      const [kind, docId] = path.slice(`${botBase}/docs/`.length).split("/");
      if (route.request().method() === "PUT") {
        rev += 1;
        return json(route, 200, { kind, docId, rev, doc: JSON.parse(route.request().postData() ?? "{}").doc });
      }
      const doc = kind === "manifest" ? draft.manifest : draft.workflows.find((w) => w.id === docId);
      return json(route, 200, { kind, docId, rev, doc });
    }
    if (path.endsWith("/api-keys"))
      return json(route, 200, { data: state === "empty" ? [] : d.apiKeys, nextCursor: null });
    // Settings → Models (task 6.2, ADR-088): no keys; the plan decides which models are included.
    if (path === `/v1/workspaces/${WS}/models`) {
      if (state === "empty") return json(route, 200, { data: [], nextCursor: null });
      // The mock workspace is on Business: premium models are listed but not included.
      const model = (id: string, tier: "standard" | "advanced" | "premium", input: number, output: number) => ({
        id,
        provider: "anthropic",
        kind: "chat",
        tier,
        contextWindow: 1_000_000,
        capabilities: { vision: true, caching: true, structuredOutput: true },
        autonomy: "untested",
        prices: { inputPerMTok: input, outputPerMTok: output },
        available: true,
        inPlan: tier !== "premium",
        keySet: true,
      });
      return json(route, 200, {
        data: [
          model("claude-haiku-5-5", "standard", 0.1, 0.5),
          { ...model("gpt-6.1-terra", "standard", 1, 5), provider: "openai", contextWindow: 400_000 },
          model("claude-sonnet-5-5", "advanced", 2, 10),
          {
            ...model("gpt-6.1-sol", "advanced", 2, 10),
            provider: "openai",
            contextWindow: 400_000,
            available: false,
            keySet: false,
          },
          model("claude-opus-5-5", "premium", 4, 20),
          {
            ...model("bge-reranker-v2-m3", "standard", 0, 0),
            provider: "tei",
            kind: "rerank",
            contextWindow: 8192,
            prices: null,
            capabilities: { vision: false, caching: false, structuredOutput: false },
            autonomy: "unsupported",
          },
        ],
        nextCursor: null,
      });
    }
    // Versions and config values (task 7.5).
    if (path.startsWith(`${botBase}/versions`) || path.startsWith(`${botBase}/config`)) {
      const method = route.request().method();
      if (method === "POST" && path === `${botBase}/versions`) {
        const body = JSON.parse(route.request().postData() ?? "{}") as { label: string; notes?: string };
        return json(route, 201, {
          ...mockVersions(rtl, draft)[0],
          id: "ver_01m7a256m0a13warwhczsj0004",
          number: 4,
          ...body,
        });
      }
      if (method === "PUT" || method === "DELETE") return route.fulfill({ status: 204 });
      if (path === `${botBase}/config`)
        return json(route, 200, { data: state === "empty" ? [] : mockConfig(rtl), nextCursor: null });
      const versions = state === "empty" ? [] : mockVersions(rtl, draft);
      if (path === `${botBase}/versions`)
        return json(route, 200, { data: versions.map(({ definition: _d, ...v }) => v), nextCursor: null });
      const one = versions.find((v) => path.startsWith(`${botBase}/versions/${v.id}`));
      if (!one) return json(route, 404, { ...internal, status: 404, code: "not_found", title: "Not found" });
      if (method === "POST") return json(route, 200, path.endsWith("/restore") ? { removedWorkflows: [] } : one);
      return json(route, 200, one);
    }
    // Connections (task 5.5).
    const connBase = `${botBase}/connections`;
    if (path.startsWith(connBase)) {
      const c = connectionsData(state);
      const rest = path.slice(connBase.length).split("/").filter(Boolean);
      const method = route.request().method();
      if (rest.length === 0) {
        return json(route, 200, { data: state === "empty" ? [] : c.connections, nextCursor: null });
      }
      const one = c.connections.find((x) => x.id === rest[0]);
      if (!one)
        return json(route, 404, {
          ...internal,
          status: 404,
          code: "not_found",
          title: ERRORS.not_found.title,
          fix: ERRORS.not_found.fix,
        });
      if (rest.length === 1) return json(route, 200, one);
      if (rest[1] === "keys") return json(route, 200, { data: c.keys, nextCursor: null });
      if (rest[1] === "deliveries") {
        const dead = url.searchParams.get("status") === "dead";
        return json(route, 200, {
          data: dead ? c.deliveries.filter((x) => x.status === "dead") : c.deliveries,
          nextCursor: null,
        });
      }
      if (rest[1] === "test" && rest[2] === "messages" && method === "POST") {
        return json(route, 200, {
          turnId: "turn_01m7a256m0a13warwhczsjhx01",
          conversationId: "conv_01m7a256m0a13warwhczsjhx88",
          status: "completed",
          messages: [
            {
              id: "msg_01m7a256m0a13warwhczsjhx01",
              conversationId: "conv_01m7a256m0a13warwhczsjhx88",
              seq: 2,
              direction: "out",
              payload: {
                type: "text",
                text:
                  state === "rtl"
                    ? "أهلاً بيك! طلبك رقم 5678 اتشحن امبارح."
                    : "Hello! Your order 5678 shipped yesterday.",
                format: "markdown",
              },
              citations: [],
              createdAt: T0,
            },
          ],
          events: [],
        });
      }
      if (rest[1] === "test" && method === "POST") {
        return json(route, 200, { delivered: false, statusCode: 503, durationMs: 412, error: "webhook_rejected" });
      }
    }
    return json(route, 404, {
      ...internal,
      status: 404,
      code: "not_found",
      title: ERRORS.not_found.title,
      fix: ERRORS.not_found.fix,
    });
  });
}

/**
 * Three versions for the Versions screens (task 7.5): v3 is live and differs from the draft (Greeting
 * says something else and Shipping FAQ has no card), v2 and v1 are older. Definitions are whole.
 */
function mockVersions(rtl: boolean, draft: { manifest: BotManifest; workflows: Workflow[] }) {
  const definition = (changed: boolean) => ({
    schemaVersion: DRAFT_SCHEMA_VERSION,
    manifest: draft.manifest,
    workflows: changed
      ? draft.workflows.map((w, i) =>
          i === 0
            ? {
                ...w,
                nodes: w.nodes.map((n) =>
                  n.type === "standard" && n.cards.length > 0
                    ? {
                        ...n,
                        cards: n.cards.map((c, j) =>
                          j === 0 && c.type === "say" && c.message.type === "text"
                            ? {
                                ...c,
                                message: {
                                  ...c.message,
                                  text: rtl ? "أهلاً بيك! أقدر أساعدك إزاي؟" : "Hi! How can I help?",
                                },
                              }
                            : c,
                        ),
                      }
                    : n,
                ),
              }
            : w,
        )
      : draft.workflows,
  });
  const by = { id: owner, name: rtl ? "نور حسن" : "Nour Hassan" };
  return [
    {
      id: "ver_01m7a256m0a13warwhczsj0003",
      number: 3,
      label: rtl ? "تدفق الاسترجاع الجديد" : "Refund flow v2",
      notes: rtl ? "أسئلة أوضح عن رقم الطلب قبل التحويل لموظف." : "Clearer order-number questions before handing off.",
      definitionHash: "a".repeat(64),
      createdBy: by,
      createdAt: "2026-11-13T10:15:00.000Z",
      live: true,
      definition: definition(true),
    },
    {
      id: "ver_01m7a256m0a13warwhczsj0002",
      number: 2,
      label: rtl ? "إصلاح سؤال اللغة" : "Fix language capture",
      notes: "",
      definitionHash: "b".repeat(64),
      createdBy: by,
      createdAt: "2026-11-11T16:02:00.000Z",
      live: false,
      definition: definition(false),
    },
    {
      id: "ver_01m7a256m0a13warwhczsj0001",
      number: 1,
      label: rtl ? "أول نسخة" : "First release",
      notes: "",
      definitionHash: "c".repeat(64),
      createdBy: null,
      createdAt: "2026-11-09T09:00:00.000Z",
      live: false,
      definition: definition(false),
    },
  ];
}

/** Config variables for the Secrets and settings tab: a setting with values and a secret set in production. */
function mockConfig(rtl: boolean) {
  return [
    {
      key: "SHOP_URL",
      secret: false,
      description: rtl ? "عنوان واجهة المتجر" : "Base URL of the shop's API.",
      declared: true,
      draft: { set: true, value: "https://staging.oasis.example/api", updatedAt: T0 },
      production: { set: true, value: "https://api.oasis.example/api", updatedAt: T0 },
    },
    {
      key: "SHOP_TOKEN",
      secret: true,
      description: null,
      declared: true,
      draft: { set: false, value: null, updatedAt: null },
      production: { set: true, value: null, updatedAt: "2026-11-12T08:00:00.000Z" },
    },
    {
      key: "OLD_WEBHOOK",
      secret: true,
      description: null,
      declared: false,
      draft: { set: true, value: null, updatedAt: T0 },
      production: { set: false, value: null, updatedAt: null },
    },
  ];
}

/**
 * Fahd as a Wakeelk v2 agent (ADR-079): the triage assistant Engosoft runs on Chatwoot for customers
 * who write again after their conversation was resolved. It works out sales / operations /
 * complaints, asks only for what is missing, and hands the conversation to the existing
 * `chatwoot-actions` service, which routes it to people exactly as it does for the Botpress bot today.
 *
 * Only the shape lives here. The instructions are customer-confidential and come from the git-ignored
 * `docs/pilot/engosoft/private/fahd/instructions.md`; secrets are referenced by name and set as
 * write-only agent secrets in the workspace, never written anywhere in the repository.
 */
import { AgentSpec, type AgentSpecInput, type BoundFieldSource } from "@wakeel/contracts";

type ToolInput = NonNullable<AgentSpecInput["tools"]>[number];

/** Replies are terra's (Eyad, 2026-11-30). Sol never answers a chat. */
export const FAHD_MODEL = "gpt-6.1-terra";

/** The live `chatwoot-actions` deployment the Botpress bot calls today (`CHATWOOT_ACTIONS_URL`). */
export const CHATWOOT_ACTIONS_URL = "https://chatwoot-actions-production-028c.up.railway.app";

/**
 * The agent secret that holds chatwoot-actions' shared secret: the value Botpress has as
 * `WEBHOOK_SECRET` today, re-entered as is (no rotation, Eyad 2026-12-15).
 */
export const ACTIONS_SECRET = "CHATWOOT_ACTIONS_SECRET";

export const DEPARTMENTS = ["sales", "operations", "complaints"] as const;
export type Department = (typeof DEPARTMENTS)[number];

/**
 * Body fields of the hand-over that the model must never write, and where they come from. A wrong
 * conversation id would route another customer's chat, so it can only come from the channel: the
 * runtime fills them as the tool's bound fields (ADR-110 §3) and the model never sees them.
 *
 * The phone is not one of them. A bound field without a value fails the whole call, so a customer
 * with no phone in Chatwoot could never be handed over, and chatwoot-actions does not read a phone:
 * people see it in the summary's «الهاتف» line.
 */
export const HAND_OVER_CONTEXT_FIELDS = {
  conversationId: { endUser: "attribute", key: "chatwootConversationId" },
  resolvedReentry: { value: true },
  isBroadcastReply: { value: false },
  source: { value: "wakeelk-fahd" },
} satisfies Record<string, BoundFieldSource>;

/** What chatwoot-actions answers a hand-over that routed the conversation (`handleBotpressCloudHandoff`). */
export const ACTIONS_OK = {
  ok: true,
  action: "botpress_cloud_handoff",
  department: "",
  routing: { action: "department_team_queue" },
} as const;

/** The hand-over call: `POST /botpress-cloud` on chatwoot-actions, the payload Botpress sends today. */
export function handOverTool(actionsUrl = CHATWOOT_ACTIONS_URL): ToolInput {
  return {
    kind: "http",
    // Live in production without a person to approve; ADR-128 keeps it as it was.
    approval: "never",
    name: "hand_over",
    description:
      "Passes the conversation to Engosoft's team for the chosen department, with the Arabic summary. Call it once, when the department and its required details are known. It returns ok when the team has the request.",
    method: "POST",
    url: `${actionsUrl.replace(/\/+$/, "")}/botpress-cloud`,
    headers: { "x-botpress-secret": { secret: ACTIONS_SECRET } },
    bind: HAND_OVER_CONTEXT_FIELDS,
    // chatwoot-actions makes several Chatwoot calls (note, status, routing, label); Botpress gave it 10 s.
    timeoutMs: 15_000,
    input: {
      type: "object",
      properties: {
        department: { type: "string", enum: [...DEPARTMENTS], description: "sales, operations or complaints." },
        summary: {
          type: "string",
          minLength: 20,
          maxLength: 1500,
          description:
            "The six-line Arabic summary from the instructions (النية، الاسم، الهاتف، الدورة، الطلب/المشكلة، سياق مهم).",
        },
        fullName: { type: "string", maxLength: 120, description: 'The customer\'s name, or "N/A".' },
        course: { type: "string", maxLength: 200, description: 'The course or package, or "N/A".' },
        complaintSummary: {
          type: "string",
          maxLength: 500,
          description: 'For complaints, the complaint in one sentence; "" otherwise.',
        },
      },
      required: ["department", "summary", "fullName", "course", "complaintSummary"],
    },
  };
}

/**
 * The hand-over of the eval build: the same name, description and input as `handOverTool`, so the
 * model sees exactly the same tool, but a sandboxed function that answers like chatwoot-actions and
 * calls nothing. A test agent built with it can take real traffic shapes over the Bridge without ever
 * touching a Chatwoot conversation; its calls show in the agent's Runs.
 */
export function evalHandOverTool(): ToolInput {
  const real = handOverTool();
  if (real.kind !== "http") throw new Error("hand_over is an http tool");
  return {
    kind: "code",
    // Live in production without a person to approve; ADR-128 keeps it as it was.
    approval: "never",
    name: real.name,
    description: real.description,
    ...(real.input ? { input: real.input } : {}),
    // A function body: the worker puts `const input = event.input;` before it and the sandbox runs it
    // inside an async function (apps/sandbox run-exec.ts), so `export default` would not parse.
    source: `return { ...${JSON.stringify(ACTIONS_OK)}, department: String(input.department ?? "") };\n`,
  };
}

/**
 * The six knowledge files the live Botpress node searches (KB `kb_01KGCMXT0N0BDY5E4DXDT0DBZK`), by
 * their Botpress file id. Nothing else is uploaded: the operations playbook (.docx) holds internal
 * procedures and a reset password, and the other KBs are duplicates, tests or unused.
 */
export const KB_FILES = [
  { fileId: "file_01KX1XRA17E4YT8YDP7P54520Y", name: "engosoft-courses.md", what: "Course database" },
  { fileId: "file_01KGHZ8Y5WC0Q0XERQY1XZ10HH", name: "engosoft-faqs.md", what: "Track FAQs" },
  { fileId: "file_01KGHPD4GKBH8880WRH475NN85", name: "engosoft-profile.md", what: "Company profile and hours" },
  { fileId: "file_01KGHGR1AAFK274H9ZFR8X2TSF", name: "engosoft-catalogue.md", what: "Bundles and catalogue" },
  { fileId: "file_01KGCN1K92PTV9TGCDYHZ61QQ1", name: "engosoft-audiences.md", what: "Audience and level" },
  { fileId: "file_01KJ2R00P4AAXX7MZKAS9GMYJP", name: "engosoft-installments.md", what: "Tabby and Tamara" },
] as const;

/** Botpress files deliberately left out, and why; the build prints them so nobody adds them back. */
export const KB_EXCLUDED = [
  { fileId: "file_01KCEZ1QMFQ4AKRRSKZ1X1NWDK", why: "internal operations playbook with a reset password" },
  { fileId: "file_01KJ2RAHAP6XHMP8JSKDT5VZX7", why: "duplicate of the installments file (orphan sales KB)" },
  { fileId: "file_01KJ29TQ8YTJP7EF9467YY6PW5", why: "purchase links; Fahd sends no links" },
] as const;

export interface FahdOptions {
  instructions: string;
  /** The workspace knowledge base holding `KB_FILES`. */
  kbId: string;
  actionsUrl?: string;
  /** `low` by default: the fixed lines and the six-line summary need little thought (ADR-058). */
  reasoning?: "none" | "low" | "medium";
  /** Build the eval agent: `evalHandOverTool` instead of the real hand-over. Never for customers. */
  evalSink?: boolean;
}

/** The agent document, validated: a spec that does not parse never leaves this function. */
export function buildFahdSpec(options: FahdOptions): AgentSpec {
  const input: AgentSpecInput = {
    specVersion: 1,
    name: options.evalSink ? "Fahd (eval)" : "Fahd",
    summary:
      "Triage for Engosoft customers who write again after a resolved conversation: sales, operations or complaints.",
    appearance: { icon: "headset", color: "human" },
    language: "auto",
    instructions: options.instructions,
    greeting: "",
    model: { id: FAHD_MODEL, reasoning: options.reasoning ?? "low", fallbacks: [] },
    knowledge: [
      {
        kbId: options.kbId,
        name: "engosoft",
        description:
          "Engosoft's courses (what each covers, duration, recorded or live, instructor, audience), bundles, FAQs, installments (Tabby, Tamara) and working hours. No prices.",
        topK: 5,
        // Most triage turns need no knowledge; searching only when asked saves a call and tokens.
        autoRetrieve: false,
        // Page cards carry links, and Fahd sends none.
        cards: false,
      },
    ],
    tools: [options.evalSink ? evalHandOverTool() : handOverTool(options.actionsUrl)],
    // A triage turn is one model call, or two with a search or the hand-over; the limits catch loops.
    limits: { modelCalls: 6, toolCalls: 4, turnSeconds: 60 },
    starters: [],
    tests: [],
  };
  return AgentSpec.parse(input);
}

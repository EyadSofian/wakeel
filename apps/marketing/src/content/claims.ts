/**
 * Typed mirror of docs/marketing/feature-claims.md. Capability text on the site comes from `wording`;
 * a test checks every id here is documented there. Change both together.
 */

export type ClaimStatus = "preview" | "planned" | "not-offered";

export interface Claim {
  id: string;
  name: string;
  status: ClaimStatus;
  /** The permitted public wording. */
  wording: string;
  /** Limits a page about this capability must state. */
  limits?: string;
}

export const claims: readonly Claim[] = [
  {
    id: "studio",
    name: "Agent builder",
    status: "preview",
    wording:
      "Describe an agent and attach documents; the Architect drafts the agent, its specialists and tools as a graph you can edit.",
    limits: "Building is designed for a desktop browser; phones are not supported for editing.",
  },
  {
    id: "specialists",
    name: "Specialist agents",
    status: "preview",
    wording:
      "A main agent hands separate jobs to specialist agents; each sees only the task it is given and returns its answer.",
  },
  {
    id: "declared-tools",
    name: "Declared tools and approvals",
    status: "preview",
    wording:
      "The agent calls only the tools listed on it, and a tool can wait for a person to approve it before it runs.",
    limits: "Model output can still be wrong. Test before you publish and ask for approval on actions that matter.",
  },
  {
    id: "sandboxed-code",
    name: "Sandboxed code",
    status: "preview",
    wording:
      "Code runs in a separate sandbox; outbound requests go through an egress service that blocks private addresses.",
  },
  {
    id: "knowledge-bases",
    name: "Knowledge bases",
    status: "preview",
    wording: "Ground answers in your own documents and pages, with the passages each answer used.",
    limits: "Sitemap sources read up to 1,000 pages. Re-ranking needs a configured rerank server.",
  },
  {
    id: "arabic-retrieval",
    name: "Arabic-aware search",
    status: "preview",
    wording: "Arabic-aware search, engineered and tested with Egyptian, Gulf and mixed Arabic–English text.",
    limits: "Engineered and tested, not perfect: review answers on your own content.",
  },
  {
    id: "tables",
    name: "Tables",
    status: "preview",
    wording: "Typed tables your agent can read, and update where you allow it, through a table tool.",
  },
  {
    id: "test-chat",
    name: "Test chat",
    status: "preview",
    wording: "Chat with the draft and see each step as it runs, before anyone else sees it.",
  },
  {
    id: "versions",
    name: "Versions",
    status: "preview",
    wording: "Publishing creates a version that never changes; each connection answers with the version you choose.",
  },
  {
    id: "bridge-api",
    name: "Bridge API",
    status: "preview",
    wording:
      "Send user messages in over HTTP; receive replies by signed webhook, by waiting on the request, or as a stream.",
    limits: "Wakeelk does not deliver messages to channels itself: your inbox or your code does.",
  },
  {
    id: "signed-webhooks",
    name: "Signed webhooks",
    status: "preview",
    wording: "Signed, retried webhook delivery with a delivery log.",
  },
  {
    id: "handoff",
    name: "Handoff",
    status: "preview",
    wording: "The bot pauses and your inbox takes over; releasing the handoff resumes automation.",
    limits: "Wakeelk is not an inbox. People answer in the tool you already use.",
  },
  {
    id: "conversation-history",
    name: "Conversation history",
    status: "preview",
    wording: "Review past conversations.",
  },
  {
    id: "traces",
    name: "Runs",
    status: "preview",
    wording: "See each step of every reply: the searches, model calls and tool calls, with their time and tokens.",
  },
  {
    id: "evaluations",
    name: "Evaluations",
    status: "preview",
    wording: "Write test cases for an agent and run them before you publish.",
    limits: "Evaluations run through the API; the Studio does not have an evaluations screen yet.",
  },
  {
    id: "usage-metering",
    name: "Usage metering",
    status: "preview",
    wording: "Usage is measured per workspace; test and evaluation traffic is not counted as conversations.",
  },
  {
    id: "hard-caps",
    name: "Hard usage caps",
    status: "planned",
    wording: "A per-workspace cap that stops model calls at a limit you set.",
  },
  {
    id: "model-providers",
    name: "Model providers",
    status: "preview",
    wording:
      "Choose from the Anthropic and OpenAI models in the platform's registry; other providers are added on request.",
    limits:
      "Only models in the platform's model registry can be selected; other providers' models are added on request.",
  },
  {
    id: "managed-models",
    name: "Models included",
    status: "preview",
    wording:
      "Models run on Wakeelk's provider accounts and are included in your plan; you choose the model, with no API keys to set up.",
    limits: "Usage is metered as AI turns against the plan's monthly allowance.",
  },
  {
    id: "chatwoot-adapter",
    name: "Chatwoot reference adapter",
    status: "preview",
    wording: "A tested reference adapter connects a Chatwoot inbox.",
    limits: "A reference adapter you run yourself, not an official Chatwoot integration.",
  },
  {
    id: "members-roles",
    name: "Members and roles",
    status: "preview",
    wording: "Workspaces with members, fixed roles, scoped API keys and an audit log.",
  },
  {
    id: "tenant-isolation",
    name: "Tenant isolation",
    status: "preview",
    wording: "Every workspace's data is separated in the database by row-level security, tested on every table.",
  },
  {
    id: "trace-redaction",
    name: "Secret redaction",
    status: "preview",
    wording: "Secrets are kept out of logs and runs.",
  },
  { id: "sso", name: "Single sign-on", status: "not-offered", wording: "" },
  {
    id: "native-channels",
    name: "Native channels",
    status: "not-offered",
    wording: "Your channels stay in the tools you already use.",
  },
  { id: "inbox", name: "Agent inbox", status: "not-offered", wording: "Wakeelk is not an inbox." },
  { id: "voice", name: "Voice", status: "not-offered", wording: "" },
  {
    id: "workflow-automation",
    name: "General workflow automation",
    status: "not-offered",
    wording: "Use n8n, Make or similar tools through webhooks.",
  },
  {
    id: "dedicated-instance",
    name: "Dedicated instance",
    status: "planned",
    wording: "Deployment requirements are discussed case by case.",
  },
];

export function claim(id: string): Claim {
  const c = claims.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown claim ${id}`);
  return c;
}

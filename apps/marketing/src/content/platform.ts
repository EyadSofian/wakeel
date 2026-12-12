/**
 * Platform feature pages. Every capability sentence here restates a claim in claims.ts; limits come
 * from the same registry so they cannot drift. Examples are illustrative and say so on the page.
 */
import type { ProductShotId } from "./product-shots";

export interface Faq {
  q: string;
  a: string;
}

export interface Feature {
  slug: string;
  name: string;
  /** Nav description, one line. */
  blurb: string;
  icon: IconName;
  group: "Build" | "Know" | "Connect" | "Observe";
  title: string;
  lead: string;
  claimIds: readonly string[];
  shot?: ProductShotId;
  steps: readonly { title: string; body: string }[];
  example: { title: string; steps: readonly string[] };
  limits: readonly string[];
  faqs: readonly Faq[];
  related: readonly string[];
}

export type IconName =
  | "workflow"
  | "sparkles"
  | "book"
  | "table"
  | "plug"
  | "hand"
  | "route"
  | "check"
  | "cpu"
  | "shield"
  | "message"
  | "store"
  | "graduation"
  | "building"
  | "briefcase"
  | "headset"
  | "trending";

export const features: readonly Feature[] = [
  {
    slug: "studio",
    name: "Studio",
    blurb: "Describe an agent and edit it as a graph",
    icon: "workflow",
    group: "Build",
    title: "From a description to a working agent.",
    lead: "Describe what the agent should do and attach your documents. The Studio builds the main agent, the specialists it hands work to and the tools it may call, shows them as one graph, and lets you test the draft before anyone else sees it.",
    claimIds: ["studio", "standard-node", "emulator", "versions"],
    shot: "canvas",
    steps: [
      {
        title: "Describe and attach",
        body: "Write the agent's job in plain language and add files or a website. The Architect proposes the agent, its specialists and its tools; nothing is added without your approval.",
      },
      {
        title: "Keep it typed",
        body: "Variables have types and scopes, and workflows declare their inputs and outputs, so a mistake shows up while you build instead of in a live conversation.",
      },
      {
        title: "Test the draft",
        body: "Chat with the draft you are editing. Each test turn has a timeline of every model call, search and tool call you can step through.",
      },
      {
        title: "Publish a version",
        body: "Publishing creates a version that never changes. Compare versions, and roll back in one step if a change does not behave.",
      },
    ],
    example: {
      title: "Example: an order-status flow",
      steps: [
        "Greeting node sends a welcome message and asks what the customer needs.",
        "A condition routes “where is my order” to an order node.",
        "The order node asks for an order number and looks it up in a table.",
        "If the order is not found, a handoff card passes the conversation to a person.",
      ],
    },
    limits: [
      "Building is designed for a desktop browser; phones are not supported for editing.",
      "Workflows are edited by one person at a time.",
    ],
    faqs: [
      {
        q: "Do I need to write code?",
        a: "Many flows need none: messages, questions, conditions, knowledge search and handoff are cards. When you need custom logic, a Run code card runs JavaScript in a sandbox.",
      },
      {
        q: "Can I test without affecting usage?",
        a: "Yes. Emulator and evaluation traffic is flagged as test traffic and is not counted as conversations.",
      },
    ],
    related: ["autonomous-engine", "traces", "evaluations"],
  },
  {
    slug: "autonomous-engine",
    name: "Autonomous nodes",
    blurb: "Let a model decide, inside limits you set",
    icon: "sparkles",
    group: "Build",
    title: "Let the model decide only where you allow it.",
    lead: "An Autonomous node gives a model a task, a list of tools and a set of exits. The model can only call the tools listed on the node and can only leave through exits you declared. The engine checks every step before it takes effect.",
    claimIds: ["autonomous-node", "standard-node", "sandboxed-code"],
    shot: "agent",
    steps: [
      {
        title: "Write the instructions",
        body: "Describe what the node is for, what it must never do, and when it should leave. Instructions are separate from anything a user writes.",
      },
      {
        title: "List the tools",
        body: "Tools come from cards you add to the node: search knowledge, look up a table, call a workflow, run code. Nothing is available implicitly.",
      },
      {
        title: "Declare the exits",
        body: "Each exit has a name and, when needed, a schema for what the model must provide, such as a summary for a handoff. The engine rejects an exit that does not exist or data that does not match.",
      },
      {
        title: "Mix fixed and free steps",
        body: "Keep payments, writes to other systems and policy wording in Standard nodes. Use an Autonomous node where open conversation helps.",
      },
    ],
    example: {
      title: "Example: an order assistant",
      steps: [
        "The node may search the help centre knowledge base and read an orders table.",
        "It answers questions about orders, shipping and returns using only what those tools return.",
        "When the customer asks for a refund, it leaves through a “refund request” exit with a summary.",
        "A Standard node then hands the conversation to the support team’s inbox.",
      ],
    },
    limits: [
      "Model output can still be wrong. Test with evaluations and keep a person in the loop for decisions that matter.",
      "Long instructions are limited in size; reference material belongs in a knowledge base.",
    ],
    faqs: [
      {
        q: "How is this different from a chatbot prompt?",
        a: "A prompt alone lets the model do anything it can phrase. Here the tools and exits are explicit, typed and validated by the engine, and every step is recorded in the trace.",
      },
      {
        q: "Which models can run an Autonomous node?",
        a: "The chat models listed in the platform’s model registry, from Anthropic and OpenAI, included in your plan.",
      },
    ],
    related: ["studio", "models", "traces"],
  },
  {
    slug: "knowledge-bases",
    name: "Knowledge bases",
    blurb: "Ground answers in your documents and pages",
    icon: "book",
    group: "Know",
    title: "Give agents the right knowledge, and show where answers came from.",
    lead: "Add files, text, single pages, sitemaps or a crawl of your site. Wakeelk splits them into passages, indexes them for both keyword and meaning, and returns the passages an answer used.",
    claimIds: ["knowledge-bases", "arabic-retrieval"],
    steps: [
      {
        title: "Add sources",
        body: "Upload files, paste text, or add a URL, a sitemap or a crawl. Web sources can re-sync every hour, six hours, day or week.",
      },
      {
        title: "Search two ways",
        body: "Search combines keyword and meaning-based retrieval, then re-ranks the best passages when a rerank server is configured.",
      },
      {
        title: "Arabic is engineered in",
        body: "Arabic text is normalised the same way when it is indexed and when it is searched, and the retrieval tests include Egyptian, Gulf and mixed Arabic–English text.",
      },
      {
        title: "Inspect the passages",
        body: "See how a document was split and which passages a search returned, so you can fix the source instead of guessing.",
      },
    ],
    example: {
      title: "Example: answering from a policy document",
      steps: [
        "A returns policy PDF and the help-centre sitemap are added to a knowledge base.",
        "A customer asks, in Arabic, whether opened items can be returned.",
        "The search card returns the matching passages; the reply quotes the policy and links the page.",
        "If no passage matches, the flow says so and offers a person.",
      ],
    },
    limits: [
      "Sitemap sources read up to 1,000 pages. Re-ranking needs a configured rerank server.",
      "Search quality depends on your content. Arabic support is engineered and tested, not perfect: review answers on your own documents.",
    ],
    faqs: [
      {
        q: "Does the model see my whole document?",
        a: "No. Search returns the most relevant passages, and only those are given to the model for that answer.",
      },
      {
        q: "Which embedding model is used?",
        a: "The embedding models listed in the platform’s model registry; the knowledge base records which one indexed it.",
      },
    ],
    related: ["tables", "autonomous-engine", "traces"],
  },
  {
    slug: "tables",
    name: "Tables",
    blurb: "Typed data your agent can read and update",
    icon: "table",
    group: "Know",
    title: "Structured data, typed and close to the conversation.",
    lead: "Tables hold rows with typed columns: prices, stock, appointments, lead details. Your agent reads and updates them through cards, code and tools, with the same validation everywhere.",
    claimIds: ["tables"],
    steps: [
      {
        title: "Define columns",
        body: "Each column has a type, so a price is a number and a date is a date. Rows that do not match are rejected with a clear error.",
      },
      {
        title: "Use rows in a flow",
        body: "A Table card finds, inserts or updates rows. Filters select the rows you mean without writing a query.",
      },
      {
        title: "Give tables to the model",
        body: "On an Autonomous node, a table becomes a tool the model can call, limited to the operations you allow.",
      },
    ],
    example: {
      title: "Example: lead capture",
      steps: [
        "A sales flow asks for name, company and interest.",
        "A Table card inserts a lead row; the column types reject an invalid email.",
        "Later turns read the row back to personalise the follow-up.",
      ],
    },
    limits: ["Tables are for operational data a bot uses, not a replacement for your CRM or database."],
    faqs: [
      {
        q: "Can I connect a table to my own database?",
        a: "Not directly. Keep your system of record where it is and expose a safe API endpoint; a Run code card can call it through the egress service.",
      },
    ],
    related: ["knowledge-bases", "studio", "bridge-api"],
  },
  {
    slug: "bridge-api",
    name: "Bridge API",
    blurb: "Connect any inbox or channel over HTTP",
    icon: "plug",
    group: "Connect",
    title: "One API between your channels and your agent.",
    lead: "The Bridge API is how your inbox, app or channel provider talks to a Wakeelk bot. Send user messages in over HTTP. Receive replies by signed webhook, by waiting on the request, or as a stream.",
    claimIds: ["bridge-api", "signed-webhooks", "handoff"],
    shot: "deliveries",
    steps: [
      {
        title: "Send messages in",
        body: "Post the user’s message with your own conversation id. Idempotency keys make retries safe.",
      },
      {
        title: "Get replies three ways",
        body: "Asynchronous signed webhooks for production, a synchronous wait for simple callers, or a server-sent event stream for live typing.",
      },
      {
        title: "Verify every webhook",
        body: "Webhooks are signed with a secret you hold and retried in order. A delivery log shows what was sent and what your server answered.",
      },
      {
        title: "Handle handoff",
        body: "When a flow hands off, you receive a handoff event and the bot stops replying until you release the conversation.",
      },
    ],
    example: {
      title: "Example: a support inbox",
      steps: [
        "Your inbox receives a WhatsApp message and posts it to the Bridge API.",
        "Wakeelk runs a turn and sends the reply to your webhook, signed.",
        "Your inbox verifies the signature and delivers the reply on WhatsApp.",
        "On handoff, the inbox assigns a person; releasing the handoff resumes the bot.",
      ],
    },
    limits: [
      "Wakeelk does not deliver messages to channels itself: your inbox or your code does.",
      "You need a server that can receive webhooks, or use the synchronous mode.",
    ],
    faqs: [
      {
        q: "Is there a ready-made connector?",
        a: "A tested reference adapter connects a Chatwoot inbox. For other systems you call the Bridge API from your own code or automation tool.",
      },
      {
        q: "How are webhooks secured?",
        a: "Each delivery carries an HMAC signature and a timestamp. Verify both before trusting the body; signing secrets can be rotated with two active at once.",
      },
    ],
    related: ["human-handoff", "traces", "studio"],
  },
  {
    slug: "human-handoff",
    name: "Human handoff",
    blurb: "Pause the bot and let your team take over",
    icon: "hand",
    group: "Connect",
    title: "Hand off when it matters, in the inbox you already use.",
    lead: "A handoff card pauses the bot and sends your system a handoff event with a reason and summary. Your inbox assigns a person. When they release the conversation, automation resumes where it should.",
    claimIds: ["handoff", "bridge-api", "inbox"],
    steps: [
      {
        title: "Decide when",
        body: "Hand off from a fixed step, such as a refund request, or let an Autonomous node leave through a handoff exit with a summary.",
      },
      {
        title: "Pass context",
        body: "The handoff event carries the reason and a summary so the person does not have to scroll back.",
      },
      {
        title: "Stay silent",
        body: "While a conversation is handed off, messages are still recorded but the bot does not reply.",
      },
      {
        title: "Release",
        body: "Your inbox calls release when the person is done; the next message starts a turn again.",
      },
    ],
    example: {
      title: "Example: support escalation",
      steps: [
        "A customer asks for a refund on a damaged order.",
        "The flow collects the order number and a photo, then hands off with a summary.",
        "The Chatwoot reference adapter adds a private note and assigns the support team.",
        "The agent resolves it and sets the conversation back to pending, which releases the handoff.",
      ],
    },
    limits: ["Wakeelk is not an inbox. People answer in the tool you already use."],
    faqs: [
      {
        q: "Can my team reply inside Wakeelk?",
        a: "No. Wakeelk is the agent; your inbox or helpdesk is where people work. That keeps channels, assignments and reporting in one place.",
      },
    ],
    related: ["bridge-api", "autonomous-engine"],
  },
  {
    slug: "traces",
    name: "Traces",
    blurb: "See every step behind every answer",
    icon: "route",
    group: "Observe",
    title: "Understand every decision your agent made.",
    lead: "Every turn records a trace: the nodes and cards that ran, what the model saw, the code it wrote, each tool call with its input and output, timings, and the variables before and after.",
    claimIds: ["traces", "conversation-history", "trace-redaction"],
    shot: "trace",
    steps: [
      {
        title: "Step through a turn",
        body: "Play a turn step by step and open any step to see its input and output.",
      },
      {
        title: "Find slow steps",
        body: "Each step shows how long it took, so you can see whether search, a tool or the model is the slow part.",
      },
      {
        title: "Replay against a draft",
        body: "Re-run a recorded turn against your draft to check that a fix changes what it should.",
      },
      {
        title: "Secrets stay out",
        body: "Keys and signing secrets are never written to traces or logs.",
      },
    ],
    example: {
      title: "Example: why did it say that?",
      steps: [
        "A customer reports a wrong delivery estimate.",
        "The trace shows the search returned last year’s shipping page.",
        "You re-sync the source, replay the turn against the draft and confirm the new answer.",
      ],
    },
    limits: ["Traces are kept for a limited retention period."],
    faqs: [
      {
        q: "Do traces include what users wrote?",
        a: "Yes, a trace records the conversation content of that turn, so treat access to traces like access to conversations. Secrets are excluded.",
      },
    ],
    related: ["evaluations", "studio", "knowledge-bases"],
  },
  {
    slug: "evaluations",
    name: "Evaluations",
    blurb: "Test cases you run before you publish",
    icon: "check",
    group: "Observe",
    title: "Check behaviour before you publish, not after.",
    lead: "Write test conversations with the outcome you expect: which node it ends in, what it must or must not say, which tool it should call. Run the suite in the Studio and review what failed.",
    claimIds: ["evaluations", "usage-metering"],
    shot: "evals",
    steps: [
      {
        title: "Write cases",
        body: "A case is a short conversation plus assertions about the result.",
      },
      {
        title: "Run the suite",
        body: "Run every case against the draft. Evaluation traffic is not counted as conversations.",
      },
      {
        title: "Review failures",
        body: "Each failure links to its trace, so you can see where the behaviour went wrong.",
      },
    ],
    example: {
      title: "Example: a release check",
      steps: [
        "Twenty cases cover greetings, prices, refunds and handoff.",
        "After editing the instructions, you run the suite.",
        "One refund case now skips the handoff; the trace shows why, and you fix the exit description.",
      ],
    },
    limits: [
      "Code cards are blocked while an evaluation runs, so cases that need them must use test data.",
      "Assertions that ask a model to judge an answer are less reliable than exact checks.",
    ],
    faqs: [
      {
        q: "Do evaluations guarantee correct answers?",
        a: "No. They catch regressions in the cases you wrote. Keep adding cases from real problems you find.",
      },
    ],
    related: ["traces", "studio", "autonomous-engine"],
  },
  {
    slug: "models",
    name: "Models",
    blurb: "Choose a model; usage is included",
    icon: "cpu",
    group: "Observe",
    title: "Your choice of model, included in your plan.",
    lead: "Wakeelk works with models through one registry: Anthropic and OpenAI are ready today, and other providers such as Gemini, Llama, Mistral and DeepSeek are added on request. There are no keys to add: choose a model for each agent and see its usage alongside each turn.",
    claimIds: ["model-providers", "managed-models", "usage-metering"],
    shot: "models",
    steps: [
      {
        title: "Choose",
        body: "Pick a model from the platform's list. It runs on Wakeelk's provider accounts; you never handle an API key.",
      },
      {
        title: "Pick per node",
        body: "Use a capable model where reasoning matters and a faster one for simple replies.",
      },
      {
        title: "Measure",
        body: "Token usage is recorded per turn, so you can see where model spend goes.",
      },
    ],
    example: {
      title: "Example: two models in one bot",
      steps: [
        "Greetings and short answers use a fast model.",
        "The advisor node uses a stronger model for comparisons.",
        "Traces show tokens per step for both.",
      ],
    },
    limits: [
      "Only the models listed in the platform’s model registry can be selected.",
      "Model usage is included in your plan and counted as AI turns.",
    ],
    faqs: [
      {
        q: "Can I use Gemini, Llama, Mistral or another provider?",
        a: "Yes, on request. Anthropic and OpenAI models are ready today; we add other providers’ models to your workspace’s registry when you ask.",
      },
    ],
    related: ["autonomous-engine", "traces"],
  },
];

export function feature(slug: string): Feature {
  const f = features.find((x) => x.slug === slug);
  if (!f) throw new Error(`Unknown feature ${slug}`);
  return f;
}

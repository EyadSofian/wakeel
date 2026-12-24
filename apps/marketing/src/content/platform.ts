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
  | "network"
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
    blurb: "Describe an agent and shape it on a graph",
    icon: "workflow",
    group: "Build",
    title: "From a description to a working agent.",
    lead: "Add your website and documents and say what the agent should do. The Wakeelk Architect drafts the main agent, the specialists it hands work to and the tools it may call. You see them as one graph, change them in plain words or by hand, and test the draft before anyone else sees it.",
    claimIds: ["studio", "specialists", "test-chat", "versions"],
    shot: "build-graph",
    steps: [
      {
        title: "Start from what you have",
        body: "Give the address of your website, drop up to 20 files (PDF, Word, Excel, PowerPoint, CSV and more) and, if you like, a few lines on what the agent is for. Reading starts at once.",
      },
      {
        title: "Ask the Architect for changes",
        body: "Write the change you want, in Arabic or English: “add a specialist for refunds”, “search the help centre before every reply”. The Architect lists what it will add or change, and nothing is kept until you apply it.",
      },
      {
        title: "Edit any part on the graph",
        body: "Click a part to open its settings: instructions, model, knowledge, or a tool’s address and inputs. Add component lists every specialist and tool, with what each one needs before it works.",
      },
      {
        title: "Test, then publish",
        body: "Chat with the draft and watch each step as it runs. Publishing creates a version that never changes; your channels answer with the version you choose.",
      },
    ],
    example: {
      title: "Example: an online store’s assistant",
      steps: [
        "You add the store’s website and its returns policy, and ask for an assistant that answers order and shipping questions.",
        "The Architect drafts a main agent with the help centre as knowledge, an orders table tool, and a specialist for returns.",
        "You ask it to hand the chat to a person when a customer is upset; it adds a handoff tool, and you apply the change.",
        "In Test you ask about an order in Arabic and see the search, the table lookup and the reply, each with its time.",
      ],
    },
    limits: [
      "Building is designed for a desktop browser; phones are not supported for editing.",
      "The Architect proposes; you decide. Review what it adds before you apply it.",
    ],
    faqs: [
      {
        q: "Do I need to write code?",
        a: "No. Agents, specialists, knowledge, tables, HTTP requests and handoff are set up in forms. A Code tool is there for the occasional calculation, and it runs JavaScript in a sandbox.",
      },
      {
        q: "Can I test without affecting usage?",
        a: "Yes. Test conversations and evaluation runs are flagged as test traffic and are not counted as conversations.",
      },
    ],
    related: ["agents-and-tools", "test-and-runs", "knowledge-bases"],
  },
  {
    slug: "agents-and-tools",
    name: "Specialists and tools",
    blurb: "A main agent, its specialists and the tools it may use",
    icon: "network",
    group: "Build",
    title: "The agent uses only what you gave it.",
    lead: "Every agent has a main agent that talks to the customer. It can hand a separate job to a specialist agent and call the tools listed on it, and nothing else. A tool that changes data or contacts someone can wait for a person on your team to approve it.",
    claimIds: ["specialists", "declared-tools", "sandboxed-code"],
    shot: "tool-approval",
    steps: [
      {
        title: "Write the instructions",
        body: "Say who the agent talks to, what it does, its tone and what it must never do. Your instructions are kept apart from anything a customer writes.",
      },
      {
        title: "Add specialists",
        body: "A specialist handles one kind of job, such as returns. It sees only the task the main agent gives it, not the whole conversation, and sends back its answer.",
      },
      {
        title: "List the tools",
        body: "Knowledge search, a table, an HTTP request to your own API, a short Code function, or handoff to a person. Each tool has a name and a sentence the model reads to decide when to call it.",
      },
      {
        title: "Ask before it acts",
        body: "Turn on “Ask a person before it runs” for any tool that writes or sends something. The run pauses and shows the action with Approve and Reject.",
      },
    ],
    example: {
      title: "Example: opening a support ticket",
      steps: [
        "The main agent answers shipping questions from the help centre and reads the orders table.",
        "A returns specialist checks whether an order can be returned and explains the next steps.",
        "When a customer reports a damaged item, the agent prepares a call to the help desk’s ticket API.",
        "Because the tool asks first, the run waits until someone on the team approves the ticket.",
      ],
    },
    limits: [
      "Model output can still be wrong. Test before you publish and ask for approval on actions that matter.",
      "Each reply has limits on model calls, tool calls and time; when one is reached, the agent says so instead of guessing.",
    ],
    faqs: [
      {
        q: "How is this different from a chatbot prompt?",
        a: "A prompt alone lets the model try anything it can phrase. Here the tools are listed on the agent, their inputs are checked, risky ones wait for approval, and every step is recorded in the run.",
      },
      {
        q: "Can a specialist use a tool that needs approval?",
        a: "No. A specialist works out of sight of the customer, so an approval inside it could not be shown. Tools that need approval belong to the main agent.",
      },
    ],
    related: ["studio", "models", "test-and-runs"],
  },
  {
    slug: "knowledge-bases",
    name: "Knowledge bases",
    blurb: "Ground answers in your documents and pages",
    icon: "book",
    group: "Know",
    title: "Give agents the right knowledge, and show where answers came from.",
    lead: "Add files, text, single pages, sitemaps or your whole website. Wakeelk splits them into passages, indexes them for both keyword and meaning, and records the passages each answer used.",
    claimIds: ["knowledge-bases", "arabic-retrieval"],
    shot: "knowledge-stages",
    steps: [
      {
        title: "Add sources",
        body: "Upload files, paste text, or add a page, a sitemap or your website. Each source shows its progress, stage by stage, and says which pages could not be read and why.",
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
        title: "Choose when to search",
        body: "Let the agent search when a question needs it, or search before every reply when nearly every question does. You set how many passages each search returns.",
      },
    ],
    example: {
      title: "Example: answering from a policy document",
      steps: [
        "A returns policy PDF and the help-centre sitemap are added to a knowledge base.",
        "A customer asks, in Arabic, whether opened items can be returned.",
        "The agent searches the knowledge base; the reply follows the policy and links the page.",
        "If nothing matches, the agent says it does not know and offers a person.",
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
    related: ["tables", "agents-and-tools", "test-and-runs"],
  },
  {
    slug: "tables",
    name: "Tables",
    blurb: "Typed data your agent can read and update",
    icon: "table",
    group: "Know",
    title: "Structured data, typed and close to the conversation.",
    lead: "Tables hold rows with typed columns: prices, stock, appointments, lead details. Add a table to an agent as a tool, and it can look rows up, or add and change them if you allow it.",
    claimIds: ["tables"],
    steps: [
      {
        title: "Define columns",
        body: "Each column has a type, so a price is a number and a date is a date. Rows that do not match are rejected with a clear error.",
      },
      {
        title: "Give the table to the agent",
        body: "A Table tool reads rows by default. Allow updates only where the agent should write, such as saving a lead.",
      },
      {
        title: "Edit rows yourself",
        body: "Open a table in the Studio to filter, add and correct rows. The agent sees the change on its next lookup.",
      },
    ],
    example: {
      title: "Example: lead capture",
      steps: [
        "The agent asks for name, company and interest.",
        "Its leads table tool, allowed to write, adds a row; the column types reject an invalid email.",
        "Later in the conversation the agent reads the row back to personalise the follow-up.",
      ],
    },
    limits: ["Tables are for operational data an agent uses, not a replacement for your CRM or database."],
    faqs: [
      {
        q: "Can I connect a table to my own database?",
        a: "Not directly. Keep your system of record where it is and expose a safe API endpoint; an HTTP request tool calls it through the egress service.",
      },
    ],
    related: ["knowledge-bases", "agents-and-tools", "bridge-api"],
  },
  {
    slug: "bridge-api",
    name: "Bridge API",
    blurb: "Connect any inbox or channel over HTTP",
    icon: "plug",
    group: "Connect",
    title: "One API between your channels and your agent.",
    lead: "The Bridge API is how your inbox, app or channel provider talks to a Wakeelk agent. Send user messages in over HTTP. Receive replies by signed webhook, by waiting on the request, or as a stream.",
    claimIds: ["bridge-api", "signed-webhooks", "handoff"],
    shot: "deliveries",
    steps: [
      {
        title: "Create a connection",
        body: "In the agent’s Connections, add one for each system that sends it messages, such as your Chatwoot adapter. It gets a key, a webhook address and a signing secret, and answers with the version you choose.",
      },
      {
        title: "Send messages in",
        body: "Post the user’s message with your own conversation id. Idempotency keys make retries safe.",
      },
      {
        title: "Get replies three ways",
        body: "Asynchronous signed webhooks for production, a synchronous wait for simple callers, or a server-sent event stream for live typing.",
      },
      {
        title: "Check every delivery",
        body: "Webhooks are signed with a secret you hold and retried in order. The Deliveries tab shows each event, its attempts and your server’s answer, and failed ones can be sent again.",
      },
    ],
    example: {
      title: "Example: a support inbox",
      steps: [
        "Your inbox receives a WhatsApp message and posts it to the Bridge API.",
        "Wakeelk runs the agent and sends the reply to your webhook, signed.",
        "Your inbox verifies the signature and delivers the reply on WhatsApp.",
        "On handoff, the inbox assigns a person; releasing the handoff resumes the agent.",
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
    related: ["human-handoff", "test-and-runs", "studio"],
  },
  {
    slug: "human-handoff",
    name: "Human handoff",
    blurb: "Pause the agent and let your team take over",
    icon: "hand",
    group: "Connect",
    title: "Hand off when it matters, in our inbox or yours.",
    lead: "Give the agent a handoff tool and say when to use it. When it hands off, the agent stops replying and your team gets the chat with the reason and a summary. They answer in the Wakeelk inbox, or your own inbox receives a signed event. When they hand the chat back, the agent picks up again.",
    claimIds: ["handoff", "bridge-api", "inbox"],
    steps: [
      {
        title: "Decide when",
        body: "Describe it in the tool’s “When to use it”: the customer asks for a person, is upset, or needs something the agent cannot do.",
      },
      {
        title: "Tell your system",
        body: "A signed handoff event carries the reason, and the whole conversation is already in your inbox.",
      },
      {
        title: "Stay silent",
        body: "While a conversation is handed off, messages are still recorded but the agent does not reply.",
      },
      {
        title: "Release",
        body: "Your inbox calls release when the person is done; the next message starts a reply again.",
      },
    ],
    example: {
      title: "Example: support escalation",
      steps: [
        "A customer asks for a refund on a damaged order.",
        "The agent collects the order number, then calls its handoff tool with the reason.",
        "The Chatwoot reference adapter adds a private note and assigns the support team.",
        "The team resolves it and sets the conversation back to pending, which releases the handoff.",
      ],
    },
    limits: [
      "With your own inbox, that inbox assigns the person and releases the chat; a reference adapter covers Chatwoot.",
    ],
    faqs: [
      {
        q: "Can my team reply inside Wakeelk?",
        a: "Yes. The inbox shows every chat, who is handling it and what the agent did. Reply to take one over, add private notes, and hand it back when you are done. You can also keep the inbox you already use.",
      },
    ],
    related: ["bridge-api", "agents-and-tools"],
  },
  {
    slug: "test-and-runs",
    name: "Test and runs",
    blurb: "See every step behind every answer",
    icon: "route",
    group: "Observe",
    title: "Understand every step your agent took.",
    lead: "Every reply is recorded as a run: the knowledge it searched, each model call with its tokens, each tool call with its input and output, and how long each step took. Watch it live in Test, or open any past run in Runs.",
    claimIds: ["test-chat", "traces", "conversation-history", "trace-redaction"],
    shot: "test-run",
    steps: [
      {
        title: "Test the draft",
        body: "Ask what your customers would ask. Each step appears as it happens, and the graph shows which part of the agent is working.",
      },
      {
        title: "Open any run",
        body: "Runs lists every message the agent answered, live and in tests. Open one to see its steps and the conversation around it.",
      },
      {
        title: "Find problems fast",
        body: "Filter to runs with a failed step or an error, and see which runs are waiting for someone to approve an action.",
      },
      {
        title: "Secrets stay out",
        body: "Keys and signing secrets are never written to runs or logs.",
      },
    ],
    example: {
      title: "Example: why did it say that?",
      steps: [
        "A customer reports a wrong delivery estimate.",
        "The run shows the search returned last year’s shipping page.",
        "You re-sync the source, ask the same question in Test and confirm the new answer.",
      ],
    },
    limits: ["Runs are kept for a limited retention period."],
    faqs: [
      {
        q: "Do runs include what users wrote?",
        a: "Yes, a run records the conversation content of that reply, so treat access to runs like access to conversations. Secrets are excluded.",
      },
      {
        q: "Are test conversations billed?",
        a: "No. Test conversations are flagged as test traffic and are not counted as conversations or AI turns.",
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
    lead: "Write test conversations with the outcome you expect: what the reply must or must not say, and which tool the agent should call. Run them against the draft and review what failed.",
    claimIds: ["evaluations", "usage-metering"],
    steps: [
      {
        title: "Write cases",
        body: "A case is a short conversation plus checks on the result.",
      },
      {
        title: "Run the suite",
        body: "Run every case against the draft. Evaluation traffic is not counted as conversations.",
      },
      {
        title: "Review failures",
        body: "Each failed case shows the reply and the check that failed, so you can see where the behaviour went wrong.",
      },
    ],
    example: {
      title: "Example: a release check",
      steps: [
        "Twenty cases cover greetings, prices, refunds and handoff.",
        "After editing the instructions, you run the suite.",
        "One refund case no longer hands off; its run shows why, and you fix the handoff tool’s “When to use it”.",
      ],
    },
    limits: [
      "Evaluations run through the API today; the Studio does not have an evaluations screen yet.",
      "Checks that ask a model to judge an answer are less reliable than exact checks.",
    ],
    faqs: [
      {
        q: "Do evaluations guarantee correct answers?",
        a: "No. They catch regressions in the cases you wrote. Keep adding cases from real problems you find.",
      },
    ],
    related: ["test-and-runs", "studio", "agents-and-tools"],
  },
  {
    slug: "models",
    name: "Models",
    blurb: "Choose a model; usage is included",
    icon: "cpu",
    group: "Observe",
    title: "Your choice of model, included in your plan.",
    lead: "Wakeelk works with models through one registry: Anthropic and OpenAI are ready today, and other providers such as Gemini, Llama, Mistral and DeepSeek are added on request. There are no keys to add: choose a model for each agent and see its usage on each run.",
    claimIds: ["model-providers", "managed-models", "usage-metering"],
    steps: [
      {
        title: "Choose",
        body: "Pick a model from the platform's list. It runs on Wakeelk's provider accounts; you never handle an API key.",
      },
      {
        title: "Pick per agent",
        body: "Use a capable model for the main agent and a faster one for a specialist with a simple job. Up to two fallback models answer if the first one fails.",
      },
      {
        title: "Set the thinking",
        body: "More thinking helps multi-step questions and costs time on every reply. Leave it on automatic or set it yourself.",
      },
      {
        title: "Measure",
        body: "Token usage is recorded on every run, so you can see where model use goes.",
      },
    ],
    example: {
      title: "Example: two models in one agent",
      steps: [
        "The main agent uses a fast model for greetings and short answers.",
        "A comparison specialist uses a stronger model with more thinking.",
        "Runs show tokens per step for both.",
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
    related: ["agents-and-tools", "test-and-runs"],
  },
];

export function feature(slug: string): Feature {
  const f = features.find((x) => x.slug === slug);
  if (!f) throw new Error(`Unknown feature ${slug}`);
  return f;
}

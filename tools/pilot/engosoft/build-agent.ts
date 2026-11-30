/**
 * Builds the Engosoft agent MVP as a `wakeel.bot` export: one Autonomous Node that answers customers
 * from the course catalogue and the website, and employees from the Engosoft workspace (MCP) and
 * Odoo. Prices are shown only by the `Show courses` card, which reads the catalogue table.
 *
 *   pnpm tsx tools/pilot/engosoft/build-agent.ts --kb kb_… --table tbl_… > engosoft.bot.json
 *
 * Reads docs/pilot/engosoft/private/{instructions.md,mcp-tools.json}; both are git-ignored.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  type BotDefinition,
  BotExport,
  newElementId,
  SCHEMA_VERSION,
  type Variable,
  validateDefinition,
} from "@wakeel/contracts";
import { CERTIFICATE_CARDS_SOURCE, showCertificatesExit } from "./certificate-cards";
import { COURSE_CARDS_SOURCE, MARKET_CODES } from "./course-cards";
import { insightsAdsTool } from "./insights-ads";
import { insightsRankTool } from "./insights-rank";
import { insightsSummaryTool } from "./insights-summary";
import { type McpToolSnapshot, mcpCodeTools } from "./mcp-tools";
import { odooLookupTool } from "./odoo-tool";

export interface AgentOptions {
  kbId: string;
  tableId: string;
  /** The `tracks` table (ADR-075); with it the customer node can read a track's levels, audience and page. */
  tracksTableId?: string;
  instructions: string;
  mcpTools: readonly McpToolSnapshot[];
  model?: string;
  utility?: string;
  /** The node's reasoning effort (ADR-058); `auto` thinks only where needed (ADR-065). */
  reasoning?: "none" | "low" | "medium" | "high" | "auto";
  /** With `reasoning: "auto"`, the customer node's model for replies that need no judgement (ADR-068); luna by default. */
  fastModel?: string;
  /** The Main workflow id of an existing bot, so its documents can be replaced in place. */
  mainWorkflowId?: string;
  /**
   * Instructions for the customer node ("ماجد"). With them, Start routes on user.attributes.mode:
   * "customer" goes to a node that has only the catalogue tools; anything else to the full agent.
   */
  customerInstructions?: string;
  /**
   * Search before each reply (ADR-055). Off for a platform without it: the instructions tell the
   * model to search first either way.
   */
  autoSearch?: boolean;
}

/**
 * The models that answer in the chat, as the live bot has them since 2026-11-30: terra writes the
 * replies, luna answers greetings and short replies (ADR-068) and is the utility model.
 */
export const REPLY_MODEL = "openai:gpt-6.1-terra";
export const FAST_MODEL = "openai:gpt-6-luna";

/**
 * Sol never answers a chat (Eyad, 2026-11-30): replies are terra's and greetings luna's. A build that
 * names Sol for the chat stops here, so the bot is never rebuilt on it by a missing flag.
 */
export function chatModel(model: string): string {
  if (/(^|:)gpt-[\d.]+-sol$/.test(model))
    throw new Error(`${model} is not used for chat replies; use ${REPLY_MODEL} or ${FAST_MODEL}`);
  return model;
}

export function buildAgent(options: AgentOptions): BotExport {
  const id = {
    main: options.mainWorkflowId ?? newElementId("wf"),
    start: newElementId("node"),
    agent: newElementId("node"),
    cards: newElementId("node"),
    exitCards: newElementId("exit"),
    kbTool: newElementId("tool"),
    router: newElementId("node"),
    customer: newElementId("node"),
    exitCardsCustomer: newElementId("exit"),
    exitCertificates: newElementId("exit"),
    certificates: newElementId("node"),
    toCustomer: newElementId("br"),
    routerCard: newElementId("card"),
  };
  const conv = (name: string, type: Variable["type"], description: string, extra: Partial<Variable> = {}) =>
    ({
      id: newElementId("var"),
      name,
      scope: "conversation",
      type,
      description,
      sensitive: false,
      ...extra,
    }) as Variable;
  const vars = {
    market: conv("market", "enum", "The customer's market for prices: EG, SA, AE or INTL.", {
      enumValues: [...MARKET_CODES],
    } as Partial<Variable>),
    lastCourseCodes: conv("lastCourseCodes", "array", "Codes of the courses last shown as price cards."),
  };

  const tools = [
    {
      id: id.kbTool,
      type: "kb_search" as const,
      name: "searchKnowledge",
      description:
        "Search Engosoft's course documents and website pages for what a course's profile does not hold: one lecture by topic, reviews, policies, offers, company information. Not for prices: prices come only from the showCourses exit.",
      kbIds: [options.kbId],
      topK: 6,
    },
    {
      id: newElementId("tool"),
      type: "table" as const,
      name: "courses",
      description:
        'The catalogue table: every published course and exam simulator with code, Arabic and English name, categories, course groups (حزم), modes, duration, instructors, page url, tracks, aliases, profile (the course page without prices: about, outcomes, audience, requirements, instructors with bios, formats and hours, certificate, lecture outline), offerings (prices and next cohorts) and priceEG, priceSA, priceAE, priceINTL (lowest price per market, for budget filters and sorting). get({ where: { code: "64" } }) for one course; find with where, search and sort to list or filter; never read prices out of it to the customer, use the showCourses exit.',
      tableId: options.tableId,
      operations: ["find", "get"] as ("find" | "get")[],
    },
    odooLookupTool(),
    insightsSummaryTool(),
    insightsAdsTool(),
    insightsRankTool(),
    ...mcpCodeTools(options.mcpTools),
  ];

  const showCoursesExit = (exitId: string) => ({
    id: exitId,
    name: "showCourses",
    description:
      "Show price cards for up to five courses: the platform renders the website's exact prices for the market, the next cohorts and the course page. Take it whenever the customer asks about price or cost. Say one short line before it; never write prices yourself.",
    schema: {
      type: "object",
      properties: {
        codes: {
          type: "array",
          items: { type: "string" },
          description: 'Course codes from the documents or the table ("كود الدورة"), e.g. ["110"].',
        },
        market: { type: "string", enum: [...MARKET_CODES], description: "EG, SA, AE or INTL." },
      },
      required: ["codes", "market"],
    },
  });
  // The customer node gets its own copies of the two catalogue tools and nothing else: no workspace,
  // dashboard, HR or Odoo tool can be called from the customer chat, whatever the model is told.
  const tracksTool = options.tracksTableId
    ? [
        {
          id: newElementId("tool"),
          type: "table" as const,
          name: "tracks",
          description:
            'Engosoft\'s professional tracks (courses in levels), website tracks and packages: name, kind, aliases, page url, hours, instructors, courses (level, name and code), codes, audience, outcomes, about. get({ where: { name: "<name as in the catalogue>" } }).',
          tableId: options.tracksTableId,
          operations: ["find", "get"] as ("find" | "get")[],
        },
      ]
    : [];
  const customerTools = [...tools.slice(0, 2), ...tracksTool].map((t) => ({ ...t, id: newElementId("tool") }));
  const split = options.customerInstructions !== undefined;

  const definition: BotDefinition = {
    schemaVersion: SCHEMA_VERSION,
    manifest: {
      name: "Wakeel Engosoft",
      description: "Engosoft agent: course advisor for customers, data analyst for employees.",
      defaultLocale: "ar",
      locales: ["ar", "en"],
      settings: {
        models: { default: chatModel(options.model ?? REPLY_MODEL), utility: options.utility ?? FAST_MODEL },
        inactivityTimeoutMinutes: 0,
        errorMessage: "حصلت مشكلة وأنا بجهّز الرد. جرّب تبعت رسالتك تاني بعد شوية.",
        quotaMessage: "المساعد مش متاح دلوقتي. جرّب تاني بعد شوية.",
        // Every typed message waits this long before the bot starts; 1.5 s was most of a greeting's delay.
        coalesceWindowMs: 300,
        transcriptTokenBudget: 8_000,
        limits: { turnSeconds: 240, stepsPerTurn: 200 },
      },
      variables: Object.values(vars),
      configVars: [
        { key: "QODO_MCP_URL", secret: false, description: "Engosoft workspace MCP endpoint." },
        { key: "QODO_MCP_TOKEN", secret: true, description: "Bearer token of the workspace MCP key the bot uses." },
        { key: "ODOO_URL", secret: false, description: "Odoo base URL, without a trailing slash." },
        { key: "ODOO_DB", secret: false, description: "Odoo database name." },
        { key: "ODOO_LOGIN", secret: false, description: "Login of the Odoo user the API key belongs to." },
        { key: "ODOO_API_KEY", secret: true, description: "Odoo API key (read-only use)." },
      ],
      mainWorkflowId: id.main,
    },
    workflows: [
      {
        id: id.main,
        name: "Main",
        kind: "main",
        inputs: [],
        outputs: [],
        variables: [],
        nodes: [
          { id: id.start, name: "Start", type: "start" },
          {
            id: id.agent,
            name: "Wakeel",
            type: "autonomous",
            instructions: options.instructions,
            tools,
            variableAccess: [
              { variableId: vars.market.id, mode: "write" },
              { variableId: vars.lastCourseCodes.id, mode: "read" },
            ],
            exits: [showCoursesExit(id.exitCards)],
            conversational: true,
            allowHandoff: false,
            maxIterations: 12,
            temperature: 0.2,
            ...(options.reasoning ? { reasoning: options.reasoning } : {}),
            messageTypes: ["text", "choice", "image"],
            busyMessage: "لحظة، بخلّص طلبك اللي فات.",
            ...(options.autoSearch === false ? {} : { autoSearch: { toolId: id.kbTool, rewrite: true } }),
          },
          ...(split
            ? [
                {
                  id: id.router,
                  name: "Who is asking",
                  type: "standard" as const,
                  cards: [
                    {
                      id: id.routerCard,
                      type: "branch" as const,
                      label: "Customer chat",
                      disabled: false,
                      // The demo page sets the mode as a user attribute, not as text a visitor could type.
                      branches: [{ id: id.toCustomer, label: "Customer", when: 'user.attributes.mode === "customer"' }],
                    },
                  ],
                },
                {
                  id: id.customer,
                  name: "Majed",
                  type: "autonomous" as const,
                  instructions: options.customerInstructions as string,
                  tools: customerTools,
                  variableAccess: [
                    { variableId: vars.market.id, mode: "write" as const },
                    { variableId: vars.lastCourseCodes.id, mode: "read" as const },
                  ],
                  exits: [showCoursesExit(id.exitCardsCustomer), showCertificatesExit(id.exitCertificates)],
                  conversational: true,
                  allowHandoff: false,
                  maxIterations: 8,
                  temperature: 0.3,
                  // Greetings and short replies on the fast model (ADR-068), everything else on terra.
                  reasoning: options.reasoning ?? "auto",
                  fastModel: chatModel(options.fastModel ?? FAST_MODEL),
                  messageTypes: ["text", "choice", "image"] as ("text" | "choice" | "image")[],
                  busyMessage: "لحظة، بخلّص ردي على رسالتك اللي فاتت.",
                },
              ]
            : []),
          {
            id: id.cards,
            name: "Show courses",
            type: "standard",
            cards: [
              {
                id: newElementId("card"),
                type: "code",
                label: "Price cards from the catalogue",
                disabled: false,
                timeoutMs: 5_000,
                source: COURSE_CARDS_SOURCE,
              },
            ],
          },
          ...(split
            ? [
                {
                  id: id.certificates,
                  name: "Show certificates",
                  type: "standard" as const,
                  cards: [
                    {
                      id: newElementId("card"),
                      type: "code" as const,
                      label: "Certificate cards from the catalogue",
                      disabled: false,
                      timeoutMs: 5_000,
                      source: CERTIFICATE_CARDS_SOURCE,
                    },
                  ],
                },
              ]
            : []),
        ],
        edges: [
          ...(split
            ? [
                { id: newElementId("edge"), from: { nodeId: id.start, port: "next" }, to: { nodeId: id.router } },
                {
                  id: newElementId("edge"),
                  from: { nodeId: id.router, port: `card:${id.routerCard}:branch:${id.toCustomer}` },
                  to: { nodeId: id.customer },
                },
                { id: newElementId("edge"), from: { nodeId: id.router, port: "next" }, to: { nodeId: id.agent } },
                {
                  id: newElementId("edge"),
                  from: { nodeId: id.customer, port: `exit:${id.exitCardsCustomer}` },
                  to: { nodeId: id.cards },
                },
                {
                  id: newElementId("edge"),
                  from: { nodeId: id.customer, port: `exit:${id.exitCertificates}` },
                  to: { nodeId: id.certificates },
                },
              ]
            : [{ id: newElementId("edge"), from: { nodeId: id.start, port: "next" }, to: { nodeId: id.agent } }]),
          {
            id: newElementId("edge"),
            from: { nodeId: id.agent, port: `exit:${id.exitCards}` },
            to: { nodeId: id.cards },
          },
        ],
        layout: {
          [id.start]: { x: 80, y: 200 },
          [id.agent]: { x: 360, y: 160 },
          [id.cards]: { x: 760, y: 160 },
          ...(split
            ? {
                [id.router]: { x: 220, y: 200 },
                [id.customer]: { x: 360, y: 420 },
                [id.certificates]: { x: 760, y: 420 },
              }
            : {}),
        },
      },
    ],
  };
  return BotExport.parse({ format: "wakeel.bot", formatVersion: 1, exportedAt: new Date().toISOString(), definition });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      kb: { type: "string" },
      "main-workflow": { type: "string" },
      "no-auto-search": { type: "boolean", default: false },
      table: { type: "string" },
      "tracks-table": { type: "string" },
      model: { type: "string" },
      utility: { type: "string" },
      reasoning: { type: "string" },
      "fast-model": { type: "string" },
    },
  });
  const efforts = ["none", "low", "medium", "high", "auto"] as const;
  if (values.reasoning && !efforts.includes(values.reasoning as (typeof efforts)[number]))
    throw new Error(`--reasoning must be one of ${efforts.join(", ")}`);
  if (!values.kb || !values.table) throw new Error("Pass --kb <knowledge base id> and --table <table id>");
  const priv = new URL("../../../docs/pilot/engosoft/private/", import.meta.url);
  const exported = buildAgent({
    kbId: values.kb,
    tableId: values.table,
    ...(values["tracks-table"] ? { tracksTableId: values["tracks-table"] } : {}),
    instructions: readFileSync(new URL("instructions.md", priv), "utf8").trim(),
    ...(existsSync(new URL("instructions-customer.md", priv))
      ? { customerInstructions: readFileSync(new URL("instructions-customer.md", priv), "utf8").trim() }
      : {}),
    mcpTools: (JSON.parse(readFileSync(new URL("mcp-tools.json", priv), "utf8")) as { tools: McpToolSnapshot[] }).tools,
    ...(values.model ? { model: values.model } : {}),
    ...(values.utility ? { utility: values.utility } : {}),
    ...(values.reasoning ? { reasoning: values.reasoning as (typeof efforts)[number] } : {}),
    ...(values["fast-model"] ? { fastModel: values["fast-model"] } : {}),
    ...(values["main-workflow"] ? { mainWorkflowId: values["main-workflow"] } : {}),
    autoSearch: !values["no-auto-search"],
  });
  const issues = validateDefinition(exported.definition, {});
  for (const i of issues) console.error(`${i.severity} ${i.code} ${i.path ?? ""} ${i.message}`);
  if (issues.some((i) => i.severity === "error")) process.exit(1);
  process.stdout.write(`${JSON.stringify(exported, null, 2)}\n`);
}

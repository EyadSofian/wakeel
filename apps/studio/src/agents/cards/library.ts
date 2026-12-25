import type {
  AgentSpecInput,
  CardCategory,
  CardManifest,
  IntegrationConnection,
  IntegrationProvider,
  ToolSpec,
} from "@wakeel/contracts/browser";
import { defaultApproval, type ToolApproval } from "@wakeel/contracts/browser";
import {
  ArrowLeftRight,
  AudioLines,
  Braces,
  CalendarClock,
  Captions,
  CreditCard,
  Database,
  FilePen,
  FileSearch,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Globe,
  Handshake,
  Headset,
  ImagePlus,
  Languages,
  type LucideIcon,
  Mail,
  MessageSquareText,
  Mic,
  Minimize2,
  Podcast,
  ScanEye,
  ScanSearch,
  ScanText,
  Send,
  ShieldCheck,
  Split,
  Table,
  Tags,
  Timer,
  UserCheck,
  Workflow,
} from "lucide-react";
import type { MessageKey } from "../../i18n";
import type { CardItemKey } from "../../i18n/messages/card-items";
import { freeName, newAiTaskTool, newImageTool, newTool } from "../model";
import { connectorCard, connectorTool } from "./connector-cards";

/**
 * The card library (ADR-116): every card the Studio offers, by category. A ready card builds a tool
 * of an existing kind (HTTP, code, CRM or handoff), so it inherits that kind's isolation and
 * approval rules; the ones that need a service we do not run yet are listed as soon, so people can
 * see what is coming and ask for it. Titles and lines are in the catalogue as
 * `cards.item.<id>.title` and `.detail`.
 */

export interface LibraryCard {
  id: string;
  category: CardCategory;
  icon: LucideIcon;
  ready: boolean;
  pack: string | null;
  /** A connector card (ADR-120): drawn with the provider's mark and added with a connection. */
  provider?: IntegrationProvider;
}

export const LIBRARY: readonly LibraryCard[] = [
  { id: "sales_record", category: "inbox_crm", icon: Handshake, ready: true, pack: null },
  { id: "hand_over", category: "inbox_crm", icon: Headset, ready: true, pack: null },
  { id: "chatwoot_note", category: "inbox_crm", icon: MessageSquareText, ready: true, pack: "Chatwoot" },
  { id: "chatwoot_assign", category: "inbox_crm", icon: UserCheck, ready: true, pack: "Chatwoot" },
  {
    id: "database_find",
    category: "apps_data",
    icon: Database,
    ready: true,
    pack: "Database",
    provider: "database",
  },
  { id: "odoo_find", category: "apps_data", icon: Database, ready: true, pack: "Odoo", provider: "odoo" },
  { id: "odoo_create", category: "apps_data", icon: Database, ready: true, pack: "Odoo", provider: "odoo" },
  {
    id: "sheets_find",
    category: "apps_data",
    icon: Table,
    ready: true,
    pack: "Google Sheets",
    provider: "google_sheets",
  },
  {
    id: "sheets_append",
    category: "apps_data",
    icon: Table,
    ready: true,
    pack: "Google Sheets",
    provider: "google_sheets",
  },
  { id: "zoho_find", category: "apps_data", icon: Handshake, ready: true, pack: "Zoho CRM", provider: "zoho_crm" },
  { id: "zoho_create", category: "apps_data", icon: Handshake, ready: true, pack: "Zoho CRM", provider: "zoho_crm" },
  { id: "zoho_note", category: "apps_data", icon: Handshake, ready: true, pack: "Zoho CRM", provider: "zoho_crm" },
  { id: "email_document", category: "apps_data", icon: Mail, ready: true, pack: "E-mail", provider: "email" },
  { id: "email_invite", category: "apps_data", icon: CalendarClock, ready: true, pack: "E-mail", provider: "email" },
  { id: "http_request", category: "apps_data", icon: Globe, ready: true, pack: null },
  { id: "payment_link", category: "apps_data", icon: CreditCard, ready: true, pack: null },
  { id: "n8n_workflow", category: "apps_data", icon: Workflow, ready: true, pack: "Automation" },
  { id: "extract_json", category: "ai_knowledge", icon: Braces, ready: true, pack: null },
  { id: "classify_intent", category: "ai_knowledge", icon: Tags, ready: true, pack: null },
  { id: "translate", category: "ai_knowledge", icon: Languages, ready: true, pack: null },
  { id: "summarize_text", category: "ai_knowledge", icon: FileText, ready: true, pack: null },
  { id: "compare_sources", category: "ai_knowledge", icon: GitCompare, ready: false, pack: null },
  { id: "validate_input", category: "utilities", icon: ShieldCheck, ready: true, pack: null },
  { id: "map_fields", category: "utilities", icon: ArrowLeftRight, ready: true, pack: null },
  { id: "wait_retry", category: "utilities", icon: Timer, ready: false, pack: null },
  { id: "run_subflow", category: "utilities", icon: Split, ready: false, pack: null },
  { id: "transcribe_voice", category: "voice", icon: Mic, ready: false, pack: "Voice" },
  { id: "generate_voice", category: "voice", icon: AudioLines, ready: false, pack: "Voice" },
  { id: "send_audio", category: "voice", icon: Send, ready: false, pack: "Voice" },
  { id: "detect_language", category: "voice", icon: Languages, ready: false, pack: "Voice" },
  { id: "translate_dub", category: "voice", icon: Podcast, ready: false, pack: "Voice" },
  { id: "generate_image", category: "media", icon: ImagePlus, ready: true, pack: "Media" },
  { id: "analyze_image", category: "media", icon: ScanEye, ready: false, pack: "Media" },
  { id: "ocr", category: "media", icon: ScanText, ready: false, pack: "Media" },
  { id: "resize_image", category: "media", icon: Minimize2, ready: false, pack: "Media" },
  { id: "captions", category: "media", icon: Captions, ready: false, pack: "Media" },
  { id: "generate_pdf", category: "documents", icon: FileText, ready: false, pack: "Documents" },
  { id: "fill_template", category: "documents", icon: FilePen, ready: false, pack: "Documents" },
  { id: "extract_fields", category: "documents", icon: ScanSearch, ready: false, pack: "Documents" },
  { id: "summarize_file", category: "documents", icon: FileSearch, ready: false, pack: "Documents" },
  { id: "export_csv", category: "documents", icon: FileSpreadsheet, ready: false, pack: "Documents" },
];

export const CATEGORY_ORDER: readonly CardCategory[] = [
  "inbox_crm",
  "apps_data",
  "ai_knowledge",
  "utilities",
  "voice",
  "media",
  "documents",
];

export const CATEGORY_KEY: Record<CardCategory, MessageKey> = {
  inbox_crm: "cards.category.inbox_crm",
  voice: "cards.category.voice",
  media: "cards.category.media",
  documents: "cards.category.documents",
  ai_knowledge: "cards.category.ai_knowledge",
  apps_data: "cards.category.apps_data",
  utilities: "cards.category.utilities",
};

/** The dashboard tile tone of each category: the palette's accent, ink, highlight and neutral, never a colour of its own (ADR-092, ADR-096). */
export const CATEGORY_TONE: Record<CardCategory, "accent" | "ink" | "highlight" | "neutral"> = {
  inbox_crm: "accent",
  apps_data: "ink",
  ai_knowledge: "highlight",
  utilities: "neutral",
  voice: "highlight",
  media: "accent",
  documents: "ink",
};

export const titleKey = (id: string) => `cards.item.${id}.title` as CardItemKey;
export const detailKey = (id: string) => `cards.item.${id}.detail` as CardItemKey;

const text = (description: string) => ({ type: "string", description });
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
});

/**
 * The tool a ready library card adds. HTTP templates use an address on a placeholder host the
 * builder replaces; the inspector then shows the same fields as any HTTP tool.
 */
export function libraryTool(
  id: string,
  spec: AgentSpecInput,
  connections: readonly IntegrationConnection[] = [],
): ToolSpec | undefined {
  const connector = connectorCard(id);
  if (connector) return connectorTool(connector, spec, connections);
  const http = (
    name: string,
    description: string,
    method: "GET" | "POST",
    url: string,
    secret: string | undefined,
    input: Record<string, unknown>,
    approval: ToolApproval = defaultApproval({ kind: "http", method }),
  ): ToolSpec => ({
    kind: "http",
    name: freeName(spec, name),
    description,
    approval,
    method,
    url,
    headers: secret ? { Authorization: { secret } } : {},
    input: input as never,
    timeoutMs: 10_000,
  });
  switch (id) {
    case "sales_record":
      return newTool(spec, "crm");
    case "hand_over":
      return newTool(spec, "handoff");
    case "chatwoot_note":
      return http(
        "chatwoot_note",
        "Adds a private note for the team to a Chatwoot conversation. Use it to leave what the customer asked or decided.",
        "POST",
        "https://chatwoot.example.com/api/v1/accounts/{account_id}/conversations/{conversation_id}/messages",
        "CHATWOOT_TOKEN",
        object(
          {
            account_id: text("The Chatwoot account id."),
            conversation_id: text("The conversation id."),
            content: text("The note."),
            private: { type: "boolean", description: "Always true for a note." },
          },
          ["account_id", "conversation_id", "content"],
        ),
      );
    case "chatwoot_assign":
      return http(
        "chatwoot_assign",
        "Assigns a Chatwoot conversation to a person or a team when the customer needs one.",
        "POST",
        "https://chatwoot.example.com/api/v1/accounts/{account_id}/conversations/{conversation_id}/assignments",
        "CHATWOOT_TOKEN",
        object(
          {
            account_id: text("The Chatwoot account id."),
            conversation_id: text("The conversation id."),
            assignee_id: { type: "number", description: "The agent's id." },
          },
          ["account_id", "conversation_id"],
        ),
      );
    case "http_request":
      return newTool(spec, "http");
    case "extract_json":
      return newAiTaskTool(spec, "extract");
    case "classify_intent":
      return newAiTaskTool(spec, "classify");
    case "translate":
      return newAiTaskTool(spec, "translate");
    case "summarize_text":
      return newAiTaskTool(spec, "summarize");
    case "generate_image":
      return newImageTool(spec);
    case "payment_link":
      return http(
        "payment_link",
        "Creates a payment link for an amount the customer agreed to. A person approves each link before it is made.",
        "POST",
        "https://payments.example.com/api/links",
        "PAYMENT_TOKEN",
        object(
          {
            amount: { type: "number", description: "The amount." },
            currency: text("The currency code, such as EGP."),
            description: text("What it is for."),
          },
          ["amount", "currency"],
        ),
        "always",
      );
    case "n8n_workflow":
      return http(
        "run_workflow",
        "Starts a workflow in n8n or Make with the details the customer gave, for work outside this chat.",
        "POST",
        "https://n8n.example.com/webhook/your-workflow",
        undefined,
        object({ summary: text("What the workflow should do and for whom.") }, ["summary"]),
      );
    case "validate_input":
      return {
        kind: "code",
        name: freeName(spec, "validate_phone"),
        description: "Checks that a phone number looks valid before the agent uses it, and returns it cleaned.",
        approval: "never",
        source:
          'const digits = String(input.value ?? "").replace(/[\\s-]/g, "");\nreturn { valid: /^\\+?[0-9]{8,15}$/.test(digits), cleaned: digits };',
        input: object({ value: text("The number to check.") }, ["value"]) as never,
      };
    case "map_fields":
      return {
        kind: "code",
        name: freeName(spec, "map_fields"),
        description: "Renames the fields of an object from one system's names to another's.",
        approval: "never",
        source:
          "const names = input.names ?? {};\nconst out = {};\nfor (const [key, value] of Object.entries(input.data ?? {})) out[names[key] ?? key] = value;\nreturn { result: out };",
        input: object(
          {
            data: { type: "object", description: "The object to rename." },
            names: { type: "object", description: "Old name to new name." },
          },
          ["data"],
        ) as never,
      };
    default:
      return undefined;
  }
}

/** The tool a workspace card adds: its tool with a name free in this agent. */
export function manifestTool(manifest: CardManifest, spec: AgentSpecInput): ToolSpec {
  return { ...manifest.tool, name: freeName(spec, manifest.name) } as ToolSpec;
}

export type Suggestion = "crm" | "erp" | "channels";

/**
 * What to offer a builder, from what the workspace and the agent already have: a deterministic
 * rule, not a model call, so it is the same every time and can be tested.
 */
export function suggestions(input: {
  channels: number;
  hasCrm: boolean;
  hasHandoff: boolean;
  hasHttpOrMcp: boolean;
}): Suggestion[] {
  const out: Suggestion[] = [];
  if (input.channels === 0) out.push("channels");
  else if (!input.hasCrm) out.push("crm");
  if (!input.hasHttpOrMcp) out.push("erp");
  return out;
}

/**
 * Integrations directory (owner brief §6). A typed registry with a status per entry. Logos are the
 * brands' own marks from the sources recorded in logos.json and docs/marketing/asset-sources.md; an
 * entry without one shows a monogram. Listing a vendor implies no partnership.
 */
import logoManifest from "./logos.json";

/**
 * Owner decision (2026-12-01): every platform is presented as connectable. "ready" means it works with
 * no custom code (reference adapter or a model in the registry); "api" means a connection through the
 * Bridge API, webhooks or the platform's own API; "on-request" means a model provider we add to the
 * registry for a customer when asked.
 */
export type IntegrationStatus = "ready" | "api" | "on-request";

export type IntegrationCategory =
  | "Inbox and support"
  | "Channels"
  | "Automation"
  | "CRM and ERP"
  | "Commerce"
  | "Data and productivity"
  | "Model providers"
  | "Developer and scheduling";

export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  ready: "Ready to use",
  api: "API connection",
  "on-request": "Added on request",
};

export const STATUS_HELP: Record<IntegrationStatus, string> = {
  ready: "Works today without custom code: a tested reference adapter, or a model in the platform's registry.",
  api: "Connected through the Bridge API, webhooks or the platform's own API. We set it up with you.",
  "on-request": "We add this provider's models to your workspace when you ask.",
};

export const STATUS_TONE: Record<IntegrationStatus, "ready" | "build" | "planned"> = {
  ready: "ready",
  api: "build",
  "on-request": "planned",
};

export interface Integration {
  id: string;
  name: string;
  aliases?: readonly string[];
  category: IntegrationCategory;
  status: IntegrationStatus;
  summary: string;
  /** How a connection is made, in one line. */
  method: string;
  url: string;
  /** Present for entries with their own page. */
  detail?: {
    howItWorks: readonly string[];
    prerequisites: readonly string[];
    limits: readonly string[];
  };
  related?: readonly string[];
}

/** When the statuses below were last reviewed against the repository. */
export const REVIEWED = "2026-12-01";

const viaInbox =
  "Through an inbox or provider that calls the Bridge API; Wakeelk does not connect to the channel itself.";
const viaApi =
  "Your bot calls the system's API from a Run code card through the egress service; the system can post events to the Bridge API.";
const viaWebhook =
  "Wakeelk calls a webhook of your workflow from a code card; your workflow can call the Bridge API back.";

export const integrations: readonly Integration[] = [
  // Inbox and support
  {
    id: "chatwoot",
    name: "Chatwoot",
    category: "Inbox and support",
    status: "ready",
    summary: "Run your bot in a Chatwoot inbox, with handoff to your agents.",
    method: "Wakeelk reference adapter between a Chatwoot agent bot and the Bridge API.",
    url: "https://www.chatwoot.com",
    detail: {
      howItWorks: [
        "Chatwoot sends incoming messages to the adapter through an agent bot webhook.",
        "The adapter forwards them to your bot’s Bridge connection with idempotency keys.",
        "Replies come back to the adapter as signed webhooks and are posted to the conversation: text, choices, cards, links.",
        "On handoff, the adapter adds a private note with the reason and summary, opens the conversation, assigns the team and adds a label.",
        "Setting the conversation back to pending releases the handoff; resolving it ends the conversation.",
      ],
      prerequisites: [
        "A Chatwoot account (cloud or self-hosted) with permission to create agent bots.",
        "A place to run the adapter container, and optionally Redis.",
        "A Bridge connection on your bot with its key and signing secret.",
      ],
      limits: [
        "You run the adapter yourself; it is reference code, not an official Chatwoot integration.",
        "Choices fall back to a numbered list on channels without Chatwoot’s option buttons.",
      ],
    },
    related: ["whatsapp", "respond-io", "n8n"],
  },
  {
    id: "respond-io",
    name: "respond.io",
    aliases: ["respond"],
    category: "Inbox and support",
    status: "api",
    summary: "Use Wakeelk as the agent behind a respond.io workspace.",
    method: "respond.io webhooks and API on one side, the Bridge API on the other, joined by your code or automation.",
    url: "https://respond.io",
    detail: {
      howItWorks: [
        "A respond.io workflow or webhook sends each incoming message to a small service you run, or to an automation tool.",
        "That service posts the message to the Bridge API and receives the reply by signed webhook or by waiting.",
        "It sends the reply back with respond.io’s messaging API.",
        "On a handoff event, it assigns the contact to a person in respond.io and pauses the bot.",
      ],
      prerequisites: [
        "A respond.io plan that includes API and webhook access.",
        "A server or automation tool to run the glue between the two APIs.",
      ],
      limits: ["We build and run the connection with you."],
    },
    related: ["chatwoot", "whatsapp", "n8n"],
  },
  {
    id: "zendesk",
    name: "Zendesk",
    category: "Inbox and support",
    status: "api",
    summary: "Answer and route Zendesk messaging conversations.",
    method: viaInbox,
    url: "https://www.zendesk.com",
  },
  {
    id: "intercom",
    name: "Intercom",
    category: "Inbox and support",
    status: "api",
    summary: "Connect Intercom conversations to a Wakeelk bot.",
    method: viaInbox,
    url: "https://www.intercom.com",
  },
  {
    id: "freshdesk",
    name: "Freshdesk",
    category: "Inbox and support",
    status: "api",
    summary: "Create and update tickets from a conversation.",
    method: viaApi,
    url: "https://www.freshworks.com/freshdesk/",
  },
  {
    id: "gorgias",
    name: "Gorgias",
    category: "Inbox and support",
    status: "api",
    summary: "Connect store support conversations.",
    method: viaInbox,
    url: "https://www.gorgias.com",
  },
  {
    id: "front",
    name: "Front",
    category: "Inbox and support",
    status: "api",
    summary: "Connect a Front channel to a bot.",
    method: viaInbox,
    url: "https://front.com",
  },
  {
    id: "help-scout",
    name: "Help Scout",
    aliases: ["helpscout"],
    category: "Inbox and support",
    status: "api",
    summary: "Create conversations for your team from a bot.",
    method: viaApi,
    url: "https://www.helpscout.com",
  },
  // Channels
  {
    id: "whatsapp",
    name: "WhatsApp Business Platform",
    aliases: ["whatsapp", "whatsapp cloud api", "meta"],
    category: "Channels",
    status: "api",
    summary: "Reach customers on WhatsApp through your inbox or provider.",
    method: viaInbox,
    url: "https://business.whatsapp.com",
    detail: {
      howItWorks: [
        "Your WhatsApp Business Platform number is connected to an inbox or provider you choose, for example a Chatwoot inbox.",
        "That inbox sends each message to your bot through the Bridge API, or through the Chatwoot reference adapter.",
        "Replies go back through the same inbox, which delivers them on WhatsApp under its own rules, such as the customer service window and message templates.",
        "Handoff assigns the chat to a person in that inbox.",
      ],
      prerequisites: [
        "A WhatsApp Business Platform account and phone number, set up with Meta or through a provider.",
        "An inbox or provider that supports the WhatsApp Cloud API.",
      ],
      limits: [
        "Wakeelk does not connect to WhatsApp directly and is not a Meta partner.",
        "No unofficial WhatsApp session automation is used or supported.",
        "Meta’s messaging fees and policies apply through your provider.",
      ],
    },
    related: ["chatwoot", "respond-io"],
  },
  {
    id: "instagram",
    name: "Instagram messaging",
    category: "Channels",
    status: "api",
    summary: "Answer Instagram direct messages through your inbox.",
    method: viaInbox,
    url: "https://www.instagram.com",
  },
  {
    id: "messenger",
    name: "Facebook Messenger",
    category: "Channels",
    status: "api",
    summary: "Answer Messenger conversations through your inbox.",
    method: viaInbox,
    url: "https://www.messenger.com",
  },
  {
    id: "facebook",
    name: "Facebook Pages",
    aliases: ["meta", "fb"],
    category: "Channels",
    status: "api",
    summary: "Answer Page messages and comments through your inbox or a Meta app.",
    method: viaInbox,
    url: "https://www.facebook.com/business",
  },
  {
    id: "youtube",
    name: "YouTube",
    category: "Channels",
    status: "api",
    summary: "Draft replies to comments through the YouTube Data API.",
    method: viaApi,
    url: "https://www.youtube.com",
  },
  {
    id: "telegram",
    name: "Telegram",
    category: "Channels",
    status: "api",
    summary: "Run a bot on Telegram through your inbox or a small relay.",
    method: viaInbox,
    url: "https://telegram.org",
  },
  {
    id: "slack",
    name: "Slack",
    category: "Channels",
    status: "api",
    summary: "Answer questions inside Slack through a Slack app you run.",
    method: viaInbox,
    url: "https://slack.com",
  },
  {
    id: "microsoft-teams",
    name: "Microsoft Teams",
    aliases: ["teams"],
    category: "Channels",
    status: "api",
    summary: "Answer in Teams through a Teams bot you run.",
    method: viaInbox,
    url: "https://www.microsoft.com/microsoft-teams",
  },
  {
    id: "web-chat",
    name: "Web chat",
    aliases: ["website", "widget"],
    category: "Channels",
    status: "api",
    summary: "Put the bot on your website through your inbox’s chat widget.",
    method: "Through your inbox’s website widget, for example Chatwoot’s. Wakeelk has no widget of its own.",
    url: "https://www.chatwoot.com",
  },
  {
    id: "email",
    name: "Email",
    category: "Channels",
    status: "api",
    summary: "Reply to email conversations through your inbox.",
    method: viaInbox,
    url: "https://www.chatwoot.com",
  },
  {
    id: "twilio",
    name: "Twilio SMS",
    aliases: ["sms", "twilio"],
    category: "Channels",
    status: "api",
    summary: "Reach customers by SMS through Twilio.",
    method: viaInbox,
    url: "https://www.twilio.com",
  },
  {
    id: "viber",
    name: "Viber",
    category: "Channels",
    status: "api",
    summary: "Answer Viber chats through your inbox or provider.",
    method: viaInbox,
    url: "https://www.viber.com",
  },
  {
    id: "line",
    name: "LINE",
    category: "Channels",
    status: "api",
    summary: "Answer LINE chats through your inbox or provider.",
    method: viaInbox,
    url: "https://www.line.me",
  },
  {
    id: "discord",
    name: "Discord",
    category: "Channels",
    status: "api",
    summary: "Answer in a Discord server through a bot you run.",
    method: viaInbox,
    url: "https://discord.com",
  },
  // Automation
  {
    id: "n8n",
    name: "n8n",
    category: "Automation",
    status: "api",
    summary: "Trigger n8n workflows from a conversation, and send events back.",
    method: viaWebhook,
    url: "https://n8n.io",
    detail: {
      howItWorks: [
        "Create an n8n workflow that starts with a Webhook node.",
        "In Wakeelk, a Run code card (or a code tool on an Autonomous node) posts to that webhook through the egress service.",
        "The workflow does the work in your other systems: save a note, send an email, create a calendar event.",
        "If the workflow needs to message the user later, it calls the Bridge API with the conversation id.",
      ],
      prerequisites: [
        "An n8n instance reachable from the internet over HTTPS.",
        "The webhook base URL stored as a bot setting, not written into code.",
      ],
      limits: [
        "Private network addresses are blocked by the egress service; the webhook must be publicly reachable.",
        "Wakeelk does not run n8n or include its workflow features.",
      ],
    },
    related: ["make", "rest-api", "google-sheets"],
  },
  {
    id: "make",
    name: "Make",
    category: "Automation",
    status: "api",
    summary: "Start Make scenarios from a conversation.",
    method: viaWebhook,
    url: "https://www.make.com",
  },
  {
    id: "zapier",
    name: "Zapier",
    category: "Automation",
    status: "api",
    summary: "Start Zaps from a conversation with a webhook trigger.",
    method: viaWebhook,
    url: "https://zapier.com",
  },
  {
    id: "pipedream",
    name: "Pipedream",
    category: "Automation",
    status: "api",
    summary: "Run Pipedream workflows from a conversation.",
    method: viaWebhook,
    url: "https://pipedream.com",
  },
  {
    id: "workato",
    name: "Workato",
    category: "Automation",
    status: "api",
    summary: "Call Workato recipes from a conversation.",
    method: viaWebhook,
    url: "https://www.workato.com",
  },
  // CRM and ERP
  {
    id: "odoo",
    name: "Odoo",
    category: "CRM and ERP",
    status: "api",
    summary: "Look up customers and create leads or tickets in Odoo.",
    method: viaApi,
    url: "https://www.odoo.com",
    detail: {
      howItWorks: [
        "Create an Odoo user for the bot with only the access rights it needs, and an API key.",
        "A Run code card calls Odoo’s external API through the egress service to read or create records, for example a CRM lead.",
        "Store the Odoo URL and key as bot secrets so they never appear in code, logs or traces.",
        "An Odoo automation can call the Bridge API to send a follow-up message.",
      ],
      prerequisites: [
        "An Odoo edition and plan that allow external API access.",
        "An Odoo instance reachable from the internet over HTTPS.",
      ],
      limits: ["We write the calls you need with you."],
    },
    related: ["hubspot", "rest-api", "n8n"],
  },
  {
    id: "hubspot",
    name: "HubSpot",
    aliases: ["hubspot crm", "service hub"],
    category: "CRM and ERP",
    status: "api",
    summary: "Create contacts and deals from qualified conversations.",
    method: viaApi,
    url: "https://www.hubspot.com",
    detail: {
      howItWorks: [
        "Create a HubSpot private app with only the scopes the bot needs, such as contacts and deals.",
        "A Run code card calls the HubSpot API through the egress service with the app’s token, stored as a bot secret.",
        "Typical calls: find a contact by email, create a contact, create a deal with the conversation summary.",
      ],
      prerequisites: ["A HubSpot account with permission to create private apps."],
      limits: ["HubSpot’s API limits apply to your account."],
    },
    related: ["salesforce", "odoo", "n8n"],
  },
  {
    id: "salesforce",
    name: "Salesforce",
    category: "CRM and ERP",
    status: "api",
    summary: "Create leads and cases from conversations.",
    method: viaApi,
    url: "https://www.salesforce.com",
  },
  {
    id: "zoho-crm",
    name: "Zoho CRM",
    aliases: ["zoho"],
    category: "CRM and ERP",
    status: "api",
    summary: "Create and update leads in Zoho CRM.",
    method: viaApi,
    url: "https://www.zoho.com/crm/",
  },
  {
    id: "microsoft-dynamics",
    name: "Microsoft Dynamics 365",
    aliases: ["dynamics", "d365"],
    category: "CRM and ERP",
    status: "api",
    summary: "Read and write Dynamics 365 records from a bot.",
    method: viaApi,
    url: "https://www.microsoft.com/dynamics-365",
  },
  {
    id: "pipedrive",
    name: "Pipedrive",
    category: "CRM and ERP",
    status: "api",
    summary: "Add leads and deals from conversations.",
    method: viaApi,
    url: "https://www.pipedrive.com",
  },
  {
    id: "erpnext",
    name: "ERPNext",
    aliases: ["frappe"],
    category: "CRM and ERP",
    status: "api",
    summary: "Look up orders and customers in ERPNext.",
    method: viaApi,
    url: "https://frappe.io/erpnext",
  },
  {
    id: "attio",
    name: "Attio",
    category: "CRM and ERP",
    status: "api",
    summary: "Create records in Attio from conversations.",
    method: viaApi,
    url: "https://attio.com",
  },
  // Commerce
  {
    id: "shopify",
    name: "Shopify",
    category: "Commerce",
    status: "api",
    summary: "Check orders and products in your Shopify store.",
    method: viaApi,
    url: "https://www.shopify.com",
    detail: {
      howItWorks: [
        "Create a custom app in your Shopify admin with read access to the data the bot needs, such as orders and products.",
        "A Run code card calls Shopify’s Admin API through the egress service with the app’s access token, stored as a bot secret.",
        "The bot asks for an order number and email, looks the order up, and replies with its status.",
        "Anything that changes an order goes to a person through handoff.",
      ],
      prerequisites: ["A Shopify store and permission to create custom apps."],
      limits: ["The bot does not take payments or change orders on its own in this pattern."],
    },
    related: ["woocommerce", "salla", "whatsapp"],
  },
  {
    id: "woocommerce",
    name: "WooCommerce",
    category: "Commerce",
    status: "api",
    summary: "Look up WooCommerce orders through its REST API.",
    method: viaApi,
    url: "https://woocommerce.com",
  },
  {
    id: "bigcommerce",
    name: "BigCommerce",
    category: "Commerce",
    status: "api",
    summary: "Look up orders and products in BigCommerce.",
    method: viaApi,
    url: "https://www.bigcommerce.com",
  },
  {
    id: "adobe-commerce",
    name: "Adobe Commerce (Magento)",
    aliases: ["magento"],
    category: "Commerce",
    status: "api",
    summary: "Look up orders through the Adobe Commerce API.",
    method: viaApi,
    url: "https://business.adobe.com/products/magento/magento-commerce.html",
  },
  {
    id: "salla",
    name: "Salla",
    aliases: ["سلة"],
    category: "Commerce",
    status: "api",
    summary: "Check orders in a Salla store through its API.",
    method: viaApi,
    url: "https://salla.sa",
  },
  {
    id: "zid",
    name: "Zid",
    aliases: ["زد"],
    category: "Commerce",
    status: "api",
    summary: "Check orders in a Zid store through its API.",
    method: viaApi,
    url: "https://zid.sa",
  },
  // Data and productivity
  {
    id: "google-sheets",
    name: "Google Sheets",
    aliases: ["sheets", "spreadsheet"],
    category: "Data and productivity",
    status: "api",
    summary: "Append rows and read lookups from a spreadsheet.",
    method: "Through an automation tool’s Google Sheets step, or the Sheets API from a code card.",
    url: "https://www.google.com/sheets/about/",
    detail: {
      howItWorks: [
        "The simplest path: a code card posts the row to an n8n, Make or Zapier webhook, and that workflow appends it to the sheet.",
        "The direct path: a code card calls the Google Sheets API through the egress service with a service account, stored as a bot secret.",
        "For data the bot reads often, such as prices, prefer a Wakeelk table and sync it from the sheet with your automation tool.",
      ],
      prerequisites: ["A Google account and, for the direct path, a Google Cloud project with the Sheets API enabled."],
      limits: ["We set the connection up with you."],
    },
    related: ["n8n", "airtable", "rest-api"],
  },
  {
    id: "google-drive",
    name: "Google Drive",
    aliases: ["drive", "docs"],
    category: "Data and productivity",
    status: "api",
    summary: "Keep a knowledge base fed from documents in Drive.",
    method: viaWebhook,
    url: "https://workspace.google.com/products/drive/",
  },
  {
    id: "gmail",
    name: "Gmail",
    aliases: ["email", "google mail"],
    category: "Data and productivity",
    status: "api",
    summary: "Send follow-up emails from a conversation.",
    method: viaApi,
    url: "https://workspace.google.com/products/gmail/",
  },
  {
    id: "google-workspace",
    name: "Google Workspace",
    aliases: ["google", "g suite"],
    category: "Data and productivity",
    status: "api",
    summary: "Work with Sheets, Drive, Calendar and Gmail from one Google account.",
    method: viaApi,
    url: "https://workspace.google.com",
  },
  {
    id: "sharepoint",
    name: "SharePoint",
    aliases: ["onedrive", "microsoft 365"],
    category: "Data and productivity",
    status: "api",
    summary: "Use SharePoint documents as knowledge sources.",
    method: viaApi,
    url: "https://www.microsoft.com/microsoft-365/sharepoint",
  },
  {
    id: "airtable",
    name: "Airtable",
    category: "Data and productivity",
    status: "api",
    summary: "Read and write Airtable records from a bot.",
    method: viaApi,
    url: "https://www.airtable.com",
  },
  {
    id: "notion",
    name: "Notion",
    category: "Data and productivity",
    status: "api",
    summary: "Create pages or database entries from a conversation.",
    method: viaApi,
    url: "https://www.notion.com",
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    category: "Data and productivity",
    status: "api",
    summary: "Create events from a conversation through your automation tool.",
    method: viaWebhook,
    url: "https://workspace.google.com/products/calendar/",
  },
  {
    id: "microsoft-excel",
    name: "Microsoft Excel",
    aliases: ["excel", "onedrive"],
    category: "Data and productivity",
    status: "api",
    summary: "Write rows to a workbook through Microsoft Graph or an automation tool.",
    method: viaWebhook,
    url: "https://www.microsoft.com/microsoft-365/excel",
  },
  // Model providers
  {
    id: "openai",
    name: "OpenAI",
    aliases: ["gpt", "chatgpt"],
    category: "Model providers",
    status: "ready",
    summary: "Chat and embedding models from OpenAI, included in your plan.",
    method: "Listed in the platform’s model registry and run on Wakeelk’s OpenAI account.",
    url: "https://openai.com",
    detail: {
      howItWorks: [
        "Nothing to set up: OpenAI models run on Wakeelk’s own provider account, so no API key is stored in your workspace.",
        "Choose an OpenAI chat model for each agent; knowledge bases use the OpenAI embedding model.",
        "Usage is recorded per turn and counted as AI turns against your plan.",
      ],
      prerequisites: ["Nothing beyond your Wakeelk plan."],
      limits: [
        "Only the OpenAI models in the platform’s model registry can be selected.",
        "Model usage counts toward your plan’s AI turns.",
      ],
    },
    related: ["anthropic", "google-gemini"],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    aliases: ["claude"],
    category: "Model providers",
    status: "ready",
    summary: "Claude chat models from Anthropic, included in your plan.",
    method: "Listed in the platform’s model registry and run on Wakeelk’s Anthropic account.",
    url: "https://www.anthropic.com",
    detail: {
      howItWorks: [
        "Nothing to set up: Claude models run on Wakeelk’s own provider account, so no API key is stored in your workspace.",
        "Choose a Claude model for each agent.",
        "Anthropic has no embedding models, so knowledge bases use an embedding model from another listed provider.",
      ],
      prerequisites: ["Nothing beyond your Wakeelk plan."],
      limits: [
        "Only the Claude models in the platform’s model registry can be selected.",
        "Model usage counts toward your plan’s AI turns.",
      ],
    },
    related: ["openai", "google-gemini"],
  },
  {
    id: "google-gemini",
    name: "Google Gemini",
    aliases: ["gemini", "google ai"],
    category: "Model providers",
    status: "on-request",
    summary: "Gemini models for your agents, added to your workspace on request.",
    method: "The platform’s model layer has a Google adapter; we add the Gemini models you need to your workspace.",
    url: "https://ai.google.dev",
    detail: {
      howItWorks: [
        "The platform’s model layer already includes a Google adapter.",
        "Tell us which Gemini models you want; we add them to the model registry with checked prices and limits.",
        "You then choose Gemini for any agent; usage is included in your plan.",
      ],
      prerequisites: ["Nothing beyond your Wakeelk plan."],
      limits: ["Gemini is added on request, after its prices and limits are checked."],
    },
    related: ["openai", "anthropic"],
  },
  {
    id: "mistral",
    name: "Mistral AI",
    aliases: ["mistral", "le chat"],
    category: "Model providers",
    status: "on-request",
    summary: "Mistral AI models for your agents, added on request.",
    method: "We add the Mistral AI models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://mistral.ai",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "Model providers",
    status: "on-request",
    summary: "DeepSeek models for your agents, added on request.",
    method: "We add the DeepSeek models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://www.deepseek.com",
  },
  {
    id: "xai",
    name: "xAI Grok",
    aliases: ["grok", "x.ai"],
    category: "Model providers",
    status: "on-request",
    summary: "xAI Grok models for your agents, added on request.",
    method: "We add the xAI Grok models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://x.ai",
  },
  {
    id: "meta-llama",
    name: "Meta Llama",
    aliases: ["llama", "meta ai"],
    category: "Model providers",
    status: "on-request",
    summary: "Meta Llama models for your agents, added on request.",
    method: "We add the Meta Llama models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://www.llama.com",
  },
  {
    id: "cohere",
    name: "Cohere",
    aliases: ["command"],
    category: "Model providers",
    status: "on-request",
    summary: "Cohere models for your agents, added on request.",
    method: "We add the Cohere models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://cohere.com",
  },
  {
    id: "groq",
    name: "Groq",
    category: "Model providers",
    status: "on-request",
    summary: "Groq models for your agents, added on request.",
    method: "We add the Groq models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://groq.com",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    category: "Model providers",
    status: "on-request",
    summary: "OpenRouter models for your agents, added on request.",
    method: "We add the OpenRouter models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://openrouter.ai",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    aliases: ["sonar"],
    category: "Model providers",
    status: "on-request",
    summary: "Perplexity models for your agents, added on request.",
    method: "We add the Perplexity models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://www.perplexity.ai",
  },
  {
    id: "azure-openai",
    name: "Azure OpenAI",
    aliases: ["azure", "microsoft"],
    category: "Model providers",
    status: "on-request",
    summary: "Azure OpenAI models for your agents, added on request.",
    method:
      "We add the Azure OpenAI models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://azure.microsoft.com/products/ai-services/openai-service",
  },
  {
    id: "together",
    name: "Together AI",
    aliases: ["together"],
    category: "Model providers",
    status: "on-request",
    summary: "Together AI models for your agents, added on request.",
    method:
      "We add the Together AI models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://www.together.ai",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    aliases: ["hf", "inference"],
    category: "Model providers",
    status: "on-request",
    summary: "Hugging Face models for your agents, added on request.",
    method:
      "We add the Hugging Face models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://huggingface.co",
  },
  {
    id: "ollama",
    name: "Ollama",
    aliases: ["local", "self-hosted"],
    category: "Model providers",
    status: "on-request",
    summary: "Ollama models for your agents, added on request.",
    method: "We add the Ollama models you need to your workspace’s model registry; usage is included in your plan.",
    url: "https://ollama.com",
  },
  // Developer and scheduling
  {
    id: "rest-api",
    name: "Any REST API",
    aliases: ["http", "api", "webhook", "custom"],
    category: "Developer and scheduling",
    status: "api",
    summary: "Call your own systems from a bot, safely.",
    method: viaApi,
    url: "https://www.rfc-editor.org/rfc/rfc9110",
    detail: {
      howItWorks: [
        "Expose the data or action the bot needs as an HTTPS endpoint you control, with its own authentication.",
        "A Run code card, or a code tool listed on an Autonomous node, calls it through the egress service.",
        "Keep keys in bot secrets; they are never written to code, logs or traces.",
        "Your system can start or continue conversations by calling the Bridge API.",
      ],
      prerequisites: ["An HTTPS endpoint reachable from the internet."],
      limits: [
        "Private and internal network addresses are blocked by the egress service.",
        "Do not give the bot direct database access; put a narrow API in front of your data.",
      ],
    },
    related: ["n8n", "odoo", "shopify"],
  },
  {
    id: "cal-com",
    name: "Cal.com",
    category: "Developer and scheduling",
    status: "api",
    summary: "Offer booking links or create bookings through the Cal.com API.",
    method: viaApi,
    url: "https://cal.com",
  },
  {
    id: "calendly",
    name: "Calendly",
    category: "Developer and scheduling",
    status: "api",
    summary: "Share scheduling links and receive booking events.",
    method: viaApi,
    url: "https://calendly.com",
  },
  {
    id: "stripe",
    name: "Stripe",
    category: "Developer and scheduling",
    status: "api",
    summary: "Look up a customer’s payment status. Wakeelk does not take payments.",
    method: viaApi,
    url: "https://stripe.com",
  },
  {
    id: "resend",
    name: "Resend",
    category: "Developer and scheduling",
    status: "api",
    summary: "Send a transactional email from a conversation.",
    method: viaApi,
    url: "https://resend.com",
  },
  {
    id: "sendgrid",
    name: "SendGrid",
    category: "Developer and scheduling",
    status: "api",
    summary: "Send a transactional email from a conversation.",
    method: viaApi,
    url: "https://sendgrid.com",
  },
  {
    id: "github",
    name: "GitHub",
    category: "Developer and scheduling",
    status: "api",
    summary: "Open issues from support conversations.",
    method: viaApi,
    url: "https://github.com",
  },
  {
    id: "asana",
    name: "Asana",
    category: "Developer and scheduling",
    status: "api",
    summary: "Create tasks from conversations.",
    method: viaApi,
    url: "https://asana.com",
  },
  {
    id: "clickup",
    name: "ClickUp",
    category: "Developer and scheduling",
    status: "api",
    summary: "Create tasks from conversations.",
    method: viaApi,
    url: "https://clickup.com",
  },
  {
    id: "jira",
    name: "Jira",
    category: "Developer and scheduling",
    status: "api",
    summary: "Create issues from conversations.",
    method: viaApi,
    url: "https://www.atlassian.com/software/jira",
  },
  {
    id: "linear",
    name: "Linear",
    category: "Developer and scheduling",
    status: "api",
    summary: "Create issues from conversations.",
    method: viaApi,
    url: "https://linear.app",
  },
];

export const CATEGORIES: readonly IntegrationCategory[] = [
  "Inbox and support",
  "Channels",
  "Automation",
  "CRM and ERP",
  "Commerce",
  "Data and productivity",
  "Model providers",
  "Developer and scheduling",
];

/** Homepage showcase, in order (owner brief §6 and the owner's 2026-12-01 list). */
export const SHOWCASE = [
  "whatsapp",
  "instagram",
  "messenger",
  "facebook",
  "chatwoot",
  "respond-io",
  "openai",
  "anthropic",
  "google-gemini",
  "meta-llama",
  "mistral",
  "deepseek",
  "shopify",
  "salla",
  "google-sheets",
  "google-drive",
  "gmail",
  "youtube",
  "hubspot",
  "odoo",
  "salesforce",
  "n8n",
  "zapier",
  "slack",
] as const;

const LOGO_FILES = new Set(logoManifest.map((l) => l.id));

/** Path of the brand's logo, or null when only the name is shown (docs/marketing/asset-sources.md). */
export function logoFor(i: Integration): string | null {
  return LOGO_FILES.has(i.id) ? `/logos/${i.id}.svg` : null;
}

export function integration(id: string): Integration {
  const i = integrations.find((x) => x.id === id);
  if (!i) throw new Error(`Unknown integration ${id}`);
  return i;
}

/** Where a card links: its own page, or the page that explains its connection pattern. */
export function integrationHref(i: Integration): string {
  if (i.detail) return `/integrations/${i.id}/`;
  if (i.category === "Inbox and support" || i.category === "Channels") return "/platform/bridge-api/";
  return "/integrations/rest-api/";
}

/** Case- and accent-insensitive match on name, aliases, category and status. */
export function matches(i: Integration, query: string): boolean {
  const q = normalise(query);
  if (!q) return true;
  const hay = [i.name, ...(i.aliases ?? []), i.category, STATUS_LABEL[i.status], i.summary].map(normalise).join(" ");
  return q.split(/\s+/).every((word) => hay.includes(word));
}

function normalise(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

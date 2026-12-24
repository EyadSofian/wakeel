/**
 * Use-case pages. Workflows are illustrative and labelled so on the page; no outcomes or metrics are
 * claimed. Integration ids must exist in integrations.ts.
 */
import type { Faq, IconName } from "./platform";

export interface Solution {
  slug: string;
  name: string;
  blurb: string;
  icon: IconName;
  title: string;
  lead: string;
  problem: readonly string[];
  workflow: readonly { step: string; detail: string; kind: "input" | "action" | "handoff" }[];
  integrations: readonly string[];
  escalation: string;
  limits: readonly string[];
  faqs: readonly Faq[];
}

export const solutions: readonly Solution[] = [
  {
    slug: "customer-support",
    name: "Customer support",
    blurb: "Answer from your policies, hand off with context",
    icon: "headset",
    title: "Support that solves the case, not just the ticket.",
    lead: "The agent reads your policy, checks the order and gives a real answer. When a case needs a person, your team opens it with the whole story in front of them.",
    problem: [
      "The same questions arrive all day, in Arabic and English, on several channels.",
      "Answers must follow the current policy, not a model’s guess.",
      "When a case needs a person, they should not have to re-read the whole conversation.",
    ],
    workflow: [
      { step: "Customer asks a question", detail: "On WhatsApp, Instagram, Messenger or your website.", kind: "input" },
      {
        step: "Search the help centre",
        detail: "The knowledge base returns the passages; the reply uses them.",
        kind: "action",
      },
      {
        step: "Look up the order",
        detail: "A table tool, or your order API through an HTTP request tool.",
        kind: "action",
      },
      {
        step: "Hand off on refunds or complaints",
        detail: "With the reason and a summary for the agent.",
        kind: "handoff",
      },
    ],
    integrations: ["chatwoot", "whatsapp", "respond-io", "zendesk", "freshdesk"],
    escalation:
      "Refunds, complaints and anything the knowledge base does not cover go to your team. The agent stays silent until they hand the chat back.",
    limits: [
      "Keep your helpdesk if you have one: it connects through its API, and we set that up with you.",
      "Answers are only as current as the sources you keep in the knowledge base.",
    ],
    faqs: [
      {
        q: "Which helpdesks can it work with?",
        a: "Chatwoot through the tested reference adapter. Others through the Bridge API and their own APIs; we set the connection up with you.",
      },
    ],
  },
  {
    slug: "sales",
    name: "Sales",
    blurb: "Qualify leads and pass them on with context",
    icon: "trending",
    title: "From first message to open deal, while your team sleeps.",
    lead: "The agent answers on price and product, asks the questions your sales team would ask, opens the deal and writes the next step. Your team wakes up to buyers, not to a list of chats.",
    problem: [
      "Leads arrive outside working hours and wait for a reply.",
      "Sales staff spend time on questions the website already answers.",
      "Lead details end up scattered across chats.",
    ],
    workflow: [
      { step: "Visitor asks about a product", detail: "On your website, WhatsApp or Instagram.", kind: "input" },
      {
        step: "Answer from the catalogue",
        detail: "Knowledge base and a prices table, nothing invented.",
        kind: "action",
      },
      { step: "Collect lead details", detail: "Typed questions, saved to a table.", kind: "action" },
      { step: "Open the deal", detail: "In Wakeelk, or in Odoo or Zoho CRM with a ready card.", kind: "action" },
      { step: "Hand off ready buyers", detail: "To the sales team with a summary.", kind: "handoff" },
    ],
    integrations: ["hubspot", "odoo", "salesforce", "n8n", "chatwoot"],
    escalation: "Ready-to-buy and custom requests go to a salesperson with the lead’s answers attached.",
    limits: [
      "Pricing and offers must come from your content; the bot does not negotiate on its own.",
      "Odoo and Zoho CRM have ready cards; other CRMs connect through their API.",
    ],
    faqs: [
      {
        q: "Can it book meetings?",
        a: "It can email a calendar invitation with a ready card. For live availability, connect your scheduling tool’s API, for example Cal.com or Calendly.",
      },
    ],
  },
  {
    slug: "ecommerce",
    name: "E-commerce",
    blurb: "Order status, product questions and returns",
    icon: "store",
    title: "“Where is my order?” answered before you see it.",
    lead: "The agent checks the order in your store, helps with sizes and stock, and walks the customer through a return. Damaged items and special cases go to a person, with the details collected.",
    problem: [
      "Most messages are “where is my order”, sizes and returns.",
      "Order data lives in the store platform, not in the chat tool.",
      "Exceptions such as damaged items need a person and evidence.",
    ],
    workflow: [
      {
        step: "Customer asks about an order",
        detail: "The agent asks for the order number or phone.",
        kind: "input",
      },
      {
        step: "Check the store",
        detail: "Your store’s order API through an HTTP request tool and the egress service.",
        kind: "action",
      },
      { step: "Explain the policy", detail: "From the returns policy in the knowledge base.", kind: "action" },
      { step: "Escalate damaged items", detail: "With the order number and photo.", kind: "handoff" },
    ],
    integrations: ["shopify", "woocommerce", "salla", "zid", "whatsapp"],
    escalation: "Damaged items, failed payments and anything outside policy go to your team.",
    limits: [
      "Store connections use each platform’s API and need its access credentials.",
      "The bot does not take payments.",
    ],
    faqs: [
      {
        q: "Is there a Shopify app?",
        a: "The connection runs through Shopify’s API from your bot’s code, with an access token you create in your store.",
      },
    ],
  },
  {
    slug: "education",
    name: "Education",
    blurb: "Course advice, enrolment questions, follow-up",
    icon: "graduation",
    title: "An advisor for every learner, at any hour.",
    lead: "The agent understands the learner’s goal, recommends from your catalogue and gives the right date and price. When they are ready to enrol, an advisor takes over knowing what they want.",
    problem: [
      "Prospective learners ask the same comparison questions in many ways.",
      "Course details change every term.",
      "Advisors need to know what the learner already asked.",
    ],
    workflow: [
      { step: "Learner describes a goal", detail: "In Arabic, English or both.", kind: "input" },
      {
        step: "Recommend from the catalogue",
        detail: "An agent limited to the catalogue search and a courses table.",
        kind: "action",
      },
      { step: "Answer schedule and price questions", detail: "From the table, not from memory.", kind: "action" },
      { step: "Hand off to an advisor", detail: "With the learner’s goal and shortlist.", kind: "handoff" },
    ],
    integrations: ["chatwoot", "whatsapp", "google-sheets", "n8n"],
    escalation: "Enrolment, payment plans and special cases go to an advisor.",
    limits: ["Recommendations depend on how complete the catalogue content is."],
    faqs: [
      {
        q: "Does it understand Egyptian and Gulf Arabic?",
        a: "Retrieval is engineered and tested with Egyptian, Gulf and mixed Arabic–English text. Test with your own learners’ phrasing before going live.",
      },
    ],
  },
  {
    slug: "enterprise",
    name: "Enterprise",
    blurb: "Review, control and deployment requirements",
    icon: "building",
    title: "AI your security team can say yes to.",
    lead: "Every tool is listed, every write can need approval, every version is kept and every answer can be traced step by step. Talk to us about capacity, deployment and integrations.",
    problem: [
      "A model must not take actions nobody approved.",
      "Changes need a review trail and a way back.",
      "Data handling must be explainable to security and legal reviewers.",
    ],
    workflow: [
      { step: "Requirements review", detail: "Channels, systems, data and approval rules.", kind: "input" },
      {
        step: "Build with explicit tools",
        detail: "Writes to systems stay in fixed steps or typed tools.",
        kind: "action",
      },
      { step: "Evaluate and publish", detail: "Test suites, immutable versions, rollback.", kind: "action" },
      { step: "People stay in control", detail: "Handoff to your teams in your tools.", kind: "handoff" },
    ],
    integrations: ["chatwoot", "salesforce", "microsoft-dynamics", "odoo", "rest-api"],
    escalation: "Approval and exception paths are designed with your team and run through your existing tools.",
    limits: [
      "Wakeelk is in private preview. We do not hold security certifications.",
      "Dedicated deployment is discussed case by case and is not a standard offer.",
    ],
    faqs: [
      {
        q: "Can you complete our security questionnaire?",
        a: "Yes, we answer questionnaires factually, including what is not yet in place. See the security page for the controls the platform is designed with.",
      },
    ],
  },
  {
    slug: "agencies",
    name: "Agencies",
    blurb: "Build and run bots for several clients",
    icon: "briefcase",
    title: "Build the agent once. Deliver it to every client.",
    lead: "Give each client a workspace of their own, start the next agent from the last one, and answer “why did it say that?” from the run itself. You set your fees, and you keep them.",
    problem: [
      "Every client has a different inbox, CRM and policy set.",
      "Hand-written bridge servers and handoff flags are rebuilt for each project.",
      "When a client asks why the bot said something, the answer must be findable.",
    ],
    workflow: [
      { step: "One workspace per client", detail: "Separate data, members and keys.", kind: "input" },
      { step: "Reuse a bot", detail: "Export a bot and import it into another workspace.", kind: "action" },
      { step: "Connect the client’s inbox", detail: "Bridge API or the Chatwoot reference adapter.", kind: "action" },
      { step: "Debug from the trace", detail: "Show the client exactly what happened.", kind: "action" },
    ],
    integrations: ["chatwoot", "n8n", "make", "respond-io", "rest-api"],
    escalation: "Each client’s team handles handoffs in their own inbox.",
    limits: ["There is no reseller programme or white-label offer."],
    faqs: [
      {
        q: "Is there a partner programme?",
        a: "Not at the moment. Contact us if you build bots for clients and want to discuss terms.",
      },
    ],
  },
];

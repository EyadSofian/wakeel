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
    title: "Support agents that answer from your policies and know when to step back.",
    lead: "Answer common questions from your own help content, look up orders, and hand the conversation to your team with a summary when a person is needed.",
    problem: [
      "The same questions arrive all day, in Arabic and English, on several channels.",
      "Answers must follow the current policy, not a model’s guess.",
      "When a case needs a person, they should not have to re-read the whole conversation.",
    ],
    workflow: [
      { step: "Customer asks a question", detail: "From your inbox, through the Bridge API.", kind: "input" },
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
      "Refunds, complaints and anything the knowledge base does not cover go to your team in your inbox. The bot stays silent until the handoff is released.",
    limits: [
      "Wakeelk is not an inbox; your helpdesk stays where your team works.",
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
    title: "Qualify leads in the conversation, and pass warm ones to your team.",
    lead: "Answer product and pricing questions from approved content, collect the details your team needs, record the lead, and hand off when the customer is ready.",
    problem: [
      "Leads arrive outside working hours and wait for a reply.",
      "Sales staff spend time on questions the website already answers.",
      "Lead details end up scattered across chats.",
    ],
    workflow: [
      { step: "Visitor asks about a product", detail: "From web chat or WhatsApp, via your inbox.", kind: "input" },
      {
        step: "Answer from the catalogue",
        detail: "Knowledge base and a prices table, nothing invented.",
        kind: "action",
      },
      { step: "Collect lead details", detail: "Typed questions, saved to a table.", kind: "action" },
      { step: "Send to your CRM", detail: "Through your CRM’s API, with an HTTP request tool.", kind: "action" },
      { step: "Hand off ready buyers", detail: "To the sales team with a summary.", kind: "handoff" },
    ],
    integrations: ["hubspot", "odoo", "salesforce", "n8n", "chatwoot"],
    escalation: "Ready-to-buy and custom requests go to a salesperson with the lead’s answers attached.",
    limits: [
      "Pricing and offers must come from your content; the bot does not negotiate on its own.",
      "CRM connections run through each CRM’s API; we set them up with you.",
    ],
    faqs: [
      {
        q: "Can it book meetings?",
        a: "Yes, through your scheduling tool’s API, for example Cal.com or Calendly, called with an HTTP request tool.",
      },
    ],
  },
  {
    slug: "ecommerce",
    name: "E-commerce",
    blurb: "Order status, product questions and returns",
    icon: "store",
    title: "Order questions handled, returns routed, stock checked.",
    lead: "Answer product questions, check order status through your store’s API, explain the returns policy and pass exceptions to a person.",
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
    title: "Course advice that stays accurate to your catalogue.",
    lead: "Help learners compare courses, understand schedules and prices, and reach an advisor, in Arabic and English.",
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
    title: "Agents your security and operations teams can review.",
    lead: "Explicit tools, typed data, versioned releases and full traces make an agent something a reviewer can read. Talk to us about capacity, deployment and integration requirements.",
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
    title: "Build bots for your clients without rebuilding the plumbing.",
    lead: "Agencies building Arabic and bilingual bots for several clients can keep each client in its own workspace, reuse patterns through export and import, and connect each client’s inbox through the same Bridge API.",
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

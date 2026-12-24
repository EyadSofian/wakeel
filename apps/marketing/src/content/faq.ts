/** FAQ answers. They must agree with commercial.ts, claims.ts and the legal drafts. */
import { SUPPORT_EMAIL } from "./commercial";
import type { Faq } from "./platform";

export const generalFaqs: readonly Faq[] = [
  {
    q: "What is Wakeelk?",
    a: "A hosted platform for building, running and debugging conversational AI agents. You give it your website and files, and it builds an agent that answers customers and works inside your systems, with an inbox, deals and tasks for your team. It is in private preview.",
  },
  {
    q: "How is it different from an inbox or helpdesk?",
    a: "Wakeelk has a full inbox, but the agent works it first: it answers, acts in your systems and brings in your team when a person is needed. If you already use another inbox, such as Chatwoot, keep it and the agent works through it.",
  },
  {
    q: "Which channels does it support?",
    a: "WhatsApp, Instagram, Messenger and a website chat connect directly. Telegram and others connect through your inbox or provider and the Bridge API, and a tested reference adapter connects Chatwoot.",
  },
  {
    q: "Do I need my own model keys?",
    a: "No. Models are included in your plan and run on Wakeelk's Anthropic and OpenAI accounts. You choose the model for each agent, and usage counts as AI turns against your plan. Other providers, such as Gemini, are added on request.",
  },
  {
    q: "How well does it handle Arabic?",
    a: "Arabic is engineered in: search normalises Arabic the same way at index and query time, and the retrieval tests include Egyptian, Gulf and mixed Arabic–English text. It is tested, not perfect, so test it on your own content.",
  },
  {
    q: "Can I test before going live?",
    a: "Yes. The Test screen lets you chat with the draft and shows each step as it runs, and evaluations run test cases before you publish. Test and evaluation traffic is not counted as conversations.",
  },
  {
    q: "What happens when a person needs to take over?",
    a: "The agent stops replying, and your team gets the chat with the reason and a summary. They answer in the Wakeelk inbox or in the one you already use, then hand the chat back to the agent.",
  },
  {
    q: "What support do you offer?",
    a: `Email support at ${SUPPORT_EMAIL}. Support scope for Enterprise is agreed in writing.`,
  },
];

export const pricingFaqs: readonly Faq[] = [
  {
    q: "What is the difference between monthly and annual billing?",
    a: "Annual billing is one payment a year with 5% off. Starter is $200 a month or $2,280 a year, Business $400 or $4,560, and Agency $600 or $6,840.",
  },
  {
    q: "Does the price include model usage?",
    a: "Yes. Model usage is included in every plan and counted as AI turns against the monthly allowance; you never open an account with a model provider. WhatsApp, your inbox, your CRM and other services bill you under their own terms.",
  },
  {
    q: "What is an AI turn?",
    a: "One message from a customer that your agent processes and answers, however many model calls or tools that answer needs. Retries and duplicate deliveries are not counted twice, and test chats in the Studio do not count.",
  },
  {
    q: "What happens when I reach an allowance?",
    a: "Allowance checks are rolling out with these plans. Once a limit is reached, new work that needs more pauses with a message saying which one. Nothing is deleted and nothing is charged automatically: you add capacity or move to a larger plan when you choose to.",
  },
  {
    q: "Can an agency charge its clients?",
    a: "Yes. On the Agency plan you set your own service fees, collect them yourself and keep them: Wakeelk takes no commission. The subscription covers using the platform; it does not let you resell or relicense Wakeelk itself.",
  },
  {
    q: "Can I buy online?",
    a: `Yes. Choose a plan on the pricing page and pay by card; after paying, create your account and your plan starts. If you already have a workspace, its owner chooses a plan in Settings, Billing. Polar takes the payment as merchant of record. For Enterprise, or to pay by invoice, write to ${SUPPORT_EMAIL}.`,
  },
  {
    q: "How do cancellation and refunds work?",
    a: "Cancellation and refund terms are set out in the refunds policy and confirmed in your order before you pay.",
  },
];

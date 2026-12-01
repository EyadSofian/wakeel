/**
 * Policy DRAFTS (owner brief §8). Original Wakeelk text; nothing is taken from another company's
 * policies. They describe only processing the repository shows, and leave out what is not decided
 * (governing law, liability limits, refund windows, subprocessors). Open points are listed in
 * docs/marketing/legal-review-notes.md, not as placeholders here. A production build refuses to run
 * until the owner and a qualified reviewer approve them (commercial.ts ownerDecisions).
 */
import { SUPPORT_EMAIL } from "./commercial";

export interface LegalSection {
  heading: string;
  body: readonly string[];
  list?: readonly string[];
}

export interface LegalDoc {
  slug: string;
  title: string;
  summary: string;
  sections: readonly LegalSection[];
}

const contact = `Contact: ${SUPPORT_EMAIL}.`;

export const legalDocs: readonly LegalDoc[] = [
  {
    slug: "terms",
    title: "Terms of service",
    summary: "The terms for using the Wakeelk platform.",
    sections: [
      {
        heading: "Who we are",
        body: [
          "Wakeelk is a hosted platform for building, running and debugging conversational AI agents. It is operated by an individual, not an incorporated company. In these terms, “we” means that operator and “you” means the person or organisation using Wakeelk.",
          contact,
        ],
      },
      {
        heading: "Accounts and workspaces",
        body: [
          "You need an account to use the platform. You are responsible for the members you invite to your workspace, for what they do there, and for keeping credentials, API keys, bridge keys and signing secrets private.",
          "You must be able to enter into a binding agreement to use Wakeelk, and you must give accurate account information.",
        ],
      },
      {
        heading: "Using the platform",
        body: [
          "While your subscription is active, you may use the platform to build and run conversational agents for your own business and, if agreed in your order, for your clients.",
          "Wakeelk is in private preview. Features may change, and some capabilities described on this site are still being hardened for production use.",
        ],
      },
      {
        heading: "Your content",
        body: [
          "Your content includes your bots, knowledge-base sources, tables, conversations, traces and settings. You keep your rights in it. You allow us to host, process and transmit it only to provide and secure the service for you.",
          "You are responsible for having the right to use your content, including personal data in conversations, and for giving any notices your users are entitled to.",
        ],
      },
      {
        heading: "AI output and human oversight",
        body: [
          "Agents use language models that can produce wrong, incomplete or inappropriate answers. You are responsible for testing your agents, deciding what they may do, and keeping a person involved where an answer or action matters.",
        ],
      },
      {
        heading: "Third-party services",
        body: [
          "Wakeelk connects to services you choose, such as model providers, inboxes, channel providers and your own systems. Those services are provided under their own terms and fees, which you agree with them directly. Model provider charges are not included in Wakeelk plan prices.",
        ],
      },
      {
        heading: "Fees and billing",
        body: [
          "Prices are shown in US dollars on the pricing page. Monthly plans are charged each month; annual plans are charged once a year in advance. The plan, limits, included usage and billing method for your subscription are confirmed in your order before any payment.",
          "Online checkout is not active yet. When it is, the payment provider and any merchant of record will be named at checkout and in these terms.",
        ],
      },
      {
        heading: "Cancellation and refunds",
        body: ["How to cancel, and when refunds apply, is described in the refunds and cancellation policy."],
      },
      {
        heading: "Acceptable use",
        body: [
          "You must follow the acceptable use policy. We may suspend a workspace that puts others or the platform at risk, and will tell you why unless the law or safety prevents it.",
        ],
      },
      {
        heading: "Ending the service",
        body: [
          "You can stop using Wakeelk at any time. When a subscription ends, you can ask us to export or delete your workspace content.",
        ],
      },
      {
        heading: "Changes to these terms",
        body: ["We will tell you about material changes before they take effect, by email or in the product."],
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy policy",
    summary: "What personal data Wakeelk handles, why, and your choices.",
    sections: [
      {
        heading: "Who is responsible",
        body: [
          "Wakeelk is operated by an individual. For data about our own customers and website visitors, we decide how it is used. For the content our customers put into the platform, including their end users’ conversations, we process it on our customers’ behalf and follow their instructions.",
          contact,
        ],
      },
      {
        heading: "Data we handle",
        body: [],
        list: [
          "Account data: name, email address, workspace and membership details, sign-in records.",
          "Customer content: bots, knowledge-base sources, tables, conversations and the traces of each turn, which can include personal data of our customers’ end users.",
          "Technical data: service logs and usage measurements, kept to run, secure and measure the service. Secrets such as API keys are kept out of logs and traces.",
          "Contact data: what you send us by email, such as a demo request.",
          "Billing data: none yet, because online checkout is not active. When it is, payment details will be handled by the payment provider.",
        ],
      },
      {
        heading: "Why we use it",
        body: [],
        list: [
          "To provide the platform you signed up for.",
          "To secure the service, prevent abuse and investigate problems.",
          "To measure usage for your workspace.",
          "To reply to you when you contact us.",
        ],
      },
      {
        heading: "Model providers and other services",
        body: [
          "When your agent calls a language model, the relevant conversation content is sent to the model provider you configured, using your own key and under your agreement with that provider. Your connected inbox and systems receive what your bot sends them.",
          "We use hosting and infrastructure providers to run the platform.",
        ],
      },
      {
        heading: "How long we keep it",
        body: [
          "Turn traces are deleted automatically after a retention period, 30 days by default. Other customer content is kept while your workspace exists and can be deleted on request when your subscription ends.",
        ],
      },
      {
        heading: "This website",
        body: [
          "wakeelk.org does not set cookies and does not use analytics or advertising trackers. See the cookie notice.",
        ],
      },
      {
        heading: "Your rights",
        body: [
          `You can ask for access to, correction of, or deletion of your personal data by writing to ${SUPPORT_EMAIL}. If your data is in a Wakeelk customer’s bot, contact that customer first; we will help them respond.`,
        ],
      },
      {
        heading: "Security",
        body: [
          "Workspaces are separated in the database, secrets are stored encrypted, and code runs in a sandbox. No system is perfectly secure; see the security page for what is and is not in place.",
        ],
      },
      {
        heading: "Changes",
        body: ["We will post changes here and tell customers about material changes."],
      },
    ],
  },
  {
    slug: "refunds",
    title: "Refunds and cancellation",
    summary: "How subscriptions renew, how to cancel and how to ask for a refund.",
    sections: [
      {
        heading: "Billing periods",
        body: [
          "Monthly plans renew each month and annual plans renew each year, unless cancelled. The amount, renewal date and any limits are confirmed in your order before payment.",
        ],
      },
      {
        heading: "How to cancel",
        body: [
          `Write to ${SUPPORT_EMAIL} from the email address on your account. We confirm the cancellation and the date your access ends.`,
        ],
      },
      {
        heading: "Refunds",
        body: [
          `To ask for a refund, write to ${SUPPORT_EMAIL} with your workspace name and the reason. When and how refunds apply is confirmed in your order before you pay, and any rights you have under consumer law are not affected.`,
        ],
      },
      {
        heading: "Charges from other providers",
        body: ["Model provider, inbox and channel fees are charged by those providers. Ask them about refunds."],
      },
    ],
  },
  {
    slug: "acceptable-use",
    title: "Acceptable use policy",
    summary: "What you may not use Wakeelk for.",
    sections: [
      {
        heading: "Do not use Wakeelk to",
        body: [],
        list: [
          "Break the law or help someone else break it.",
          "Send spam or unsolicited bulk messages, or get around a channel provider’s messaging rules.",
          "Impersonate a person or organisation, or hide that users are talking to an automated agent where the law or a channel requires you to say so.",
          "Collect or use personal data without a lawful basis, or access data or systems you are not authorised to access.",
          "Produce content that sexualises minors, promotes violence or harassment, or is otherwise harmful.",
          "Probe, overload or attack the platform, other workspaces or the systems your bots call; or try to escape the code sandbox.",
          "Resell or share access to the platform without our written agreement.",
        ],
      },
      {
        heading: "Model and channel rules",
        body: ["You must also follow the usage policies of the model providers and channel providers you connect."],
      },
      {
        heading: "Enforcement",
        body: [`We may suspend a workspace that breaks this policy. Report misuse to ${SUPPORT_EMAIL}.`],
      },
    ],
  },
  {
    slug: "cookies",
    title: "Cookie notice",
    summary: "Which cookies Wakeelk uses.",
    sections: [
      {
        heading: "This website",
        body: [
          "wakeelk.org sets no cookies and loads no analytics or advertising scripts, so there is nothing to consent to here.",
        ],
      },
      {
        heading: "The Wakeelk Studio",
        body: [
          "When you sign in to the Studio, it sets strictly necessary session cookies to keep you signed in and to protect forms against cross-site requests. They are not used for tracking.",
        ],
      },
    ],
  },
];

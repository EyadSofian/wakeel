/**
 * The policy text. Original Wakeelk wording; nothing is taken from another company's policies, and
 * it describes only processing the repository actually shows.
 *
 * It is written for an **individual trading on their own account** (owner, 2026-12-01), so it never
 * says "company", never claims a registration number, and never implies a separate legal person
 * stands behind it.
 *
 * Whether it is in effect is `legalIsEffective()`, not a constant here: until the owner's name, the
 * commercial terms, the owner's approval, a legal review and an effective date are all set, every
 * page carries the draft notice and stays `noindex`. Sentences that would state an unset number or
 * mechanic as a promise are omitted rather than guessed, which is why several sections below are
 * assembled instead of written out. Open points stay in docs/marketing/legal-review-notes.md.
 */
import { dataDeletion, legalIdentity, legalTerms, SUPPORT_EMAIL } from "./commercial";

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

/**
 * Who the operator is, as a sentence. With the legal name set it reads as a contract should. Without
 * it the sentence is still true and simply names nobody: an invented name in a contract is worse
 * than an unfinished one, and the draft notice is showing for exactly as long as it is unset.
 */
const operatorSentence = legalIdentity.operatorLegalName
  ? `It is operated by ${legalIdentity.operatorLegalName}, an individual trading on their own account in ${legalIdentity.country}.`
  : `It is operated by one individual trading on their own account in ${legalIdentity.country}, whose legal name appears here once these terms take effect.`;

/** Only sentences for values the owner has actually set reach the page. */
const stated = (...sentences: (string | null)[]): string[] => sentences.filter((x): x is string => x !== null);

const cancellationSentence =
  legalTerms.cancellationTakesEffect === "end_of_period"
    ? "Cancelling stops the next renewal. Your access continues until the end of the period you have already paid for."
    : legalTerms.cancellationTakesEffect === "immediately"
      ? "Cancelling ends your access to paid features straight away."
      : null;

const refundWindowSentence =
  legalTerms.refundWindowDays !== null
    ? `The refund period is ${legalTerms.refundWindowDays} days, counted from the date of the charge you are asking about — not from the date you signed up. A request made inside that period is refunded in full for that charge.`
    : null;

/** What we will not refund. Stated plainly so a request is never refused on an unwritten ground. */
const refundExceptions: string[] | null =
  legalTerms.refundWindowDays !== null
    ? [
        "Charges older than the refund period. Cancelling instead stops the next renewal.",
        "Charges made by model providers, inboxes, channel providers or other services you connect. Those are not ours to refund; ask that provider.",
      ]
    : null;

const consumerRightsSentence =
  legalTerms.sellsToConsumers === true
    ? "If you bought as a consumer rather than for a business, your statutory cancellation and refund rights apply in addition to this policy and are not reduced by it."
    : legalTerms.sellsToConsumers === false
      ? "Wakeelk is sold for business use. This policy is the whole of what is offered on refunds."
      : null;

/**
 * Deletion, as the platform can actually do it. Three sentences rather than one, because the honest
 * answer has three parts: what happens on its own, what happens when you ask, and what a backup or
 * the tax law keeps regardless. See the note on `dataDeletion` in commercial.ts.
 */
const deletionSentences: string[] = [
  `Write to ${SUPPORT_EMAIL} to have your workspace content deleted, and we delete it within ${dataDeletion.withinDaysOfRequest} days of the request.`,
  dataDeletion.automaticOnTermination
    ? "Content is also deleted automatically when a subscription ends."
    : "Ending a subscription does not delete your content by itself, so that you do not lose it by letting a plan lapse. Ask us when you want it gone.",
  "A copy may remain in a database backup for a period after deletion, and records we must keep for tax or accounting, such as the fact and amount of a payment, are kept for as long as the law requires.",
];

export const legalDocs: readonly LegalDoc[] = [
  {
    slug: "terms",
    title: "Terms of service",
    summary: "The terms for using the Wakeelk platform.",
    sections: [
      {
        heading: "Who we are",
        body: [
          `Wakeelk is a hosted platform for building, running and debugging conversational AI agents. ${operatorSentence} Wakeelk is not an incorporated company, and there is no company behind it: your agreement is with that individual.`,
          "In these terms, “we” means that operator and “you” means the person or organisation using Wakeelk. By creating an account or using Wakeelk you agree to these terms. If you do not agree, do not use it.",
          contact,
        ],
      },
      {
        heading: "Accounts and workspaces",
        body: [
          "You need an account to use the platform. You are responsible for the members you invite to your workspace, for what they do there, and for keeping credentials, API keys, bridge keys and signing secrets private.",
          "You must be able to enter into a binding agreement to use Wakeelk, and you must give accurate account information.",
          "Wakeelk is sold to businesses and to people acting for business or professional purposes. It is not offered to consumers, and by subscribing you confirm you are not buying as one.",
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
        heading: "Our intellectual property",
        body: [
          "We own Wakeelk: the platform, its software, documentation, designs and brand. Your subscription gives you a limited, non-exclusive right to use the platform for as long as it is active. Nothing in these terms transfers any of our intellectual property to you.",
        ],
      },
      {
        heading: "Infringing or unlawful content",
        body: [
          `If you believe content in a Wakeelk workspace infringes your rights or is unlawful, write to ${SUPPORT_EMAIL} with what it is and where it is. We may remove or disable the content or the workspace while we look into it, and we may end the access of an account that repeatedly infringes.`,
        ],
      },
      {
        heading: "AI output and human oversight",
        body: [
          "Agents use language models that can produce wrong, incomplete or inappropriate answers. We do not guarantee that any output is accurate, complete or suitable for your purpose. You are responsible for testing your agents, deciding what they may do, and keeping a person involved where an answer or action matters.",
          "You are responsible for what your agents say and do, including to your own customers.",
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
          "Our order process is conducted by our online reseller Polar Software, Inc. (Polar). Polar is the Merchant of Record for all our orders.",
          "Payments are taken by Polar, which acts as the merchant of record and authorised reseller for the transaction. Polar collects the payment, charges any tax that applies and issues your receipt, under Polar’s own buyer terms (polar.sh/legal/checkout-buyer-terms), which you accept at checkout. Your subscription to the platform remains an agreement with us.",
          "We never receive or store your card details. Changing a payment method, and the invoices and billing history for your subscription, are handled through Polar’s customer portal, opened from Settings, Billing in the Studio.",
        ],
      },
      {
        heading: "Cancellation and refunds",
        body: ["How to cancel, and when refunds apply, is described in the refunds and cancellation policy."],
      },
      {
        heading: "Acceptable use",
        body: [
          "You must follow the acceptable use policy. In particular you must not use Wakeelk for anything unlawful, for fraud or spam, to infringe anyone’s intellectual property, or to interfere with the security of the platform or of other people’s systems, for example by distributing malware, probing for weaknesses or scraping.",
        ],
      },
      {
        heading: "Availability",
        body: [
          "We work to keep Wakeelk running, but we do not guarantee that it will be uninterrupted, error-free or available at any particular time. We may change or maintain it, and we will try to warn you beforehand when that will affect you.",
        ],
      },
      {
        heading: "Suspension and termination",
        body: [
          "We may suspend or end your access if you materially breach these terms, if a payment fails and is not put right, if your use puts the security of the platform or other customers at risk or looks fraudulent, or if you repeatedly or seriously break the acceptable use policy. Where we can, we will tell you why and give you the chance to put it right first, unless the law or safety prevents it.",
          "You can stop using Wakeelk at any time. When a subscription ends, you can ask us to export or delete your workspace content.",
        ],
      },
      {
        heading: "Our liability",
        body: [
          "Wakeelk is provided as it is. To the extent the law allows, we are not liable for indirect or consequential loss, lost profit, lost data or lost business, and our total liability for any claim connected with the platform is limited to the fees you paid us for it in the twelve months before the event that gave rise to the claim.",
          "Nothing in these terms limits a liability that the law does not allow to be limited.",
        ],
      },
      {
        heading: "Governing law",
        body: [
          `These terms are governed by the law of ${legalIdentity.governingLaw}, where the operator is based, and the courts there have jurisdiction over any dispute about them. Nothing in this section takes away a right you have under the law of the country you live in that cannot be taken away by agreement.`,
          "Polar’s buyer terms govern the payment transaction itself and may name a different law for that part.",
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
          `Wakeelk is a service of one individual trading on their own account in ${legalIdentity.country}${legalIdentity.operatorLegalName ? `, ${legalIdentity.operatorLegalName}` : ""}, who is the data controller for it. For data about our own customers and website visitors, we decide how it is used. For the content our customers put into the platform, including their end users’ conversations, we process it on our customers’ behalf and follow their instructions.`,
          ...(legalIdentity.businessAddress ? [`Address: ${legalIdentity.businessAddress}.`] : []),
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
          "Billing data: we hold the plan you are on, your billing period and the identifiers Polar gives us for your subscription records. Card details are handled by Polar and never reach us.",
        ],
      },
      {
        heading: "Why we use it",
        body: [],
        list: [
          "To provide the platform you signed up for. Basis: performing our contract with you.",
          "To secure the service, prevent abuse and investigate problems. Basis: our legitimate interest in keeping the service safe.",
          "To measure usage for your workspace and to bill for it. Basis: performing our contract with you, and our legal duty to keep payment records.",
          "To reply to you when you contact us. Basis: our legitimate interest in answering you, or steps you ask for before a contract.",
        ],
      },
      {
        heading: "Model providers and other services",
        body: [
          "When your agent calls a language model, the relevant conversation content is sent to the model provider you configured, using your own key and under your agreement with that provider. Your connected inbox and systems receive what your bot sends them.",
          "The services we use to run Wakeelk itself are:",
        ],
        list: [
          "Railway — hosting for the platform and its database.",
          "Resend — delivery of account email, such as verification and password-reset messages, sent from accounts@notify.wakeelk.org.",
          "Polar — payment, tax and invoicing as merchant of record. Polar receives the details it needs to take payment and issue invoices, and handles them under its own privacy policy.",
        ],
      },
      {
        heading: "How long we keep it",
        body: [
          `Turn traces, and the stored payloads behind them, are deleted automatically after a retention period, ${dataDeletion.traceRetentionDays} days by default. That one runs on its own.`,
          "Everything else — bots, knowledge-base sources, tables, conversations and uploaded files — is kept for as long as your workspace exists.",
          ...deletionSentences,
        ],
      },
      {
        heading: "Who receives your data",
        body: [
          "We share personal data only with the services listed above, with professional advisers where we need their advice, and with authorities where the law requires it. We do not sell personal data.",
        ],
      },
      {
        heading: "Where your data is processed",
        body: [
          "Our service providers may process data in other countries than the one you are in. Where the law requires safeguards for such a transfer, we rely on the safeguards our providers offer, such as standard contractual clauses, or on your instructions.",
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
          `You can ask for access to your personal data, for it to be corrected or deleted, to restrict or object to how we use it, to receive a copy of it in a portable format, and to withdraw consent where we rely on it, by writing to ${SUPPORT_EMAIL}. We answer within one month. If your data is in a Wakeelk customer’s bot, contact that customer first; we will help them respond.`,
          "If you are not satisfied with our answer, you can complain to the data protection authority where you live or work.",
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
          "Payments are taken by Polar as merchant of record, so your receipt shows Polar as the seller.",
        ],
      },
      {
        heading: "How to cancel",
        body: stated(
          `Write to ${SUPPORT_EMAIL} from the email address on your account, or cancel yourself from the billing portal when your subscription was bought through checkout. We confirm the cancellation and the date your access ends.`,
          cancellationSentence,
          "No further renewal is charged once a cancellation has taken effect.",
          "Your workspace stays readable to its members after that date, and you can ask us to export your content. It is not deleted unless you ask; see the privacy policy.",
        ),
      },
      {
        heading: "Refunds",
        body: stated(
          `To ask for a refund, write to ${SUPPORT_EMAIL} from the email address on your account, with your workspace name, the charge you mean and the reason.`,
          refundWindowSentence,
          "You can also ask Polar directly, as merchant of record, at support@polar.sh, using the email address on the order.",
          "We answer every request. We will tell you whether it is refunded and why, and we do not refuse a request on a ground that is not written here.",
          "An approved refund is paid by Polar, as the merchant of record, back to the card or account the payment came from. It normally reaches you within a few working days of approval, though the time depends on your bank.",
          consumerRightsSentence,
        ),
      },
      {
        heading: "What is not refunded",
        body: stated(
          refundExceptions === null
            ? "The exceptions to a refund are confirmed in your order before you pay."
            : "These are the only grounds on which a refund is refused:",
        ),
        ...(refundExceptions === null ? {} : { list: refundExceptions }),
      },
      {
        heading: "Charges from other providers",
        body: [
          "Model provider, inbox and channel fees are charged by those providers under their own terms. Ask them about refunds.",
        ],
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
          "Send spam or unsolicited bulk messages, run marketing campaigns or broadcasts, or get around a channel provider’s messaging rules. Wakeelk has no bulk, scheduled or outbound messaging feature, and building one on top of it through the Bridge API is a breach of this policy.",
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

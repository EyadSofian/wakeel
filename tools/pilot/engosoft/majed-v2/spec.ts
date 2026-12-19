/**
 * Majed as a Studio v2 agent (ADR-079): Engosoft's website assistant, rebuilt from the live
 * Botpress bot. Pure: the caller reads the private files and passes their text in.
 *
 * What moved where, and why (the long version is in `README.md` next to this file):
 * - The 28 K-character Botpress prompt is rewritten shorter; the course catalogue is a compact
 *   index inside the instructions, so course, link, mode and instructor questions need no search
 *   hop. The knowledge base keeps descriptions, bios and company facts.
 * - The Botpress transitions to Execute Code nodes become tools the model calls and keeps talking
 *   after: the same n8n webhooks for notes, the calendar and the quiz e-mail.
 * - Both handoff transitions become one handoff tool; the Majed bridge (Chatwoot side) opens the
 *   conversation, assigns the team, posts the summary as a private note and alerts staff, which the
 *   live bot never did (its "sendPrivateNote" node only repeated the assignment).
 * - No web search: the live node had an unrestricted one, and every link it could find was
 *   forbidden by the prompt anyway (see README).
 */
import { type AgentSpec, type AgentSpecInput, AgentSpec as AgentSpecSchema, type ToolSpec } from "@wakeel/contracts";
import { sandboxSource } from "../sandbox-source";

/** Replies come from terra; Sol never answers a chat (Eyad, 2026-11-30). */
export const MAJED_MODEL = "gpt-6.1-terra";
export const MAJED_FALLBACK = "gpt-6-luna";

/**
 * The n8n webhooks the live bot calls today, reused as they are (no new tokens, no new flows).
 * They take no credential, so their addresses are secrets: they live in the private
 * `majed-v2/webhooks.json` and are never written in this repository.
 */
export interface MajedWebhooks {
  saveNotes: string;
  calendar: string;
  quizEmail: string;
}

/** The placeholder in the private instructions where the catalogue index goes. */
export const CATALOGUE_SLOT = "{{CATALOGUE}}";

export interface MajedOptions {
  /** The knowledge base holding the cleaned courses file, instructor bios and company facts. */
  kbId: string;
  webhooks: MajedWebhooks;
  /** The private instructions, with {{CATALOGUE}} where the index goes. */
  instructions: string;
  /** `renderIndex(catalogue)`. */
  catalogueIndex: string;
  model?: string;
  reasoning?: AgentSpec["model"]["reasoning"];
}

/** Refuses Sol for a chat model, so a stray flag can never put Majed on it. */
export function chatModel(model: string): string {
  if (/(^|:)gpt-[\d.]+-sol$/u.test(model)) throw new Error(`${model} never answers chats; use ${MAJED_MODEL}`);
  return model;
}

const email = { type: "string", format: "email", description: "The address the user confirmed in the chat." };
const fullName = { type: "string", maxLength: 200, description: "The user's full name, from the context or the chat." };
const courseName = {
  type: "string",
  maxLength: 200,
  description: "The course these are for (Arabic title), or an empty string.",
};

/**
 * Cairo's date and time. The platform's date line is UTC and has no time of day, and a reminder
 * "tomorrow at 9" asked at 1 a.m. Cairo is still "today" in UTC. Egypt keeps summer time again
 * since 2023: UTC+3 from the last Friday of April to the last Thursday of October, else UTC+2.
 */
export function cairoNow(now: Date): { date: string; time: string; weekday: string; utcOffset: string } {
  const y = now.getUTCFullYear();
  const lastDay = (month: number, weekday: number) => {
    const d = new Date(Date.UTC(y, month + 1, 0));
    while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() - 1);
    return d;
  };
  // Summer time starts at 00:00 local (UTC+2) on the last Friday of April and ends at 24:00
  // local (UTC+3) on the last Thursday of October.
  const start = lastDay(3, 5).getTime() - 2 * 3600e3;
  const end = lastDay(9, 4).getTime() + 21 * 3600e3;
  const offset = now.getTime() >= start && now.getTime() < end ? 3 : 2;
  const local = new Date(now.getTime() + offset * 3600e3);
  const pad = (n: number) => String(n).padStart(2, "0");
  const days = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  return {
    date: `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
    weekday: days[local.getUTCDay()] ?? "",
    utcOffset: `+0${offset}:00`,
  };
}

/** The `cairo_now` tool body: the function above, run in the sandbox on the sandbox's clock. */
export const CAIRO_NOW_SOURCE = `${sandboxSource("cairoNow", cairoNow)}\nreturn cairoNow(new Date());`;

export function majedTools(webhooks: MajedWebhooks): ToolSpec[] {
  const tools: AgentSpecInput["tools"] = [
    {
      kind: "http",
      // Live in production without a person to approve; ADR-128 keeps it as it was.
      approval: "never",
      name: "save_notes",
      description:
        "Saves the trainee's organised notes or lesson summary and e-mails them as a PDF. Only after he reviewed the notes and confirmed the e-mail address.",
      method: "POST",
      url: webhooks.saveNotes,
      input: {
        type: "object",
        properties: {
          notes: { type: "string", minLength: 1, maxLength: 20000, description: "The notes exactly as shown to him." },
          fullName,
          email,
          courseName,
        },
        required: ["notes", "fullName", "email", "courseName"],
      },
      timeoutMs: 30_000,
    },
    {
      kind: "http",
      // Live in production without a person to approve; ADR-128 keeps it as it was.
      approval: "never",
      name: "create_calendar_event",
      description:
        "Adds a study session or reminder to the trainee's Google Calendar (Cairo time). Only after he confirmed the title, date, time and e-mail address.",
      method: "POST",
      url: webhooks.calendar,
      input: {
        type: "object",
        properties: {
          eventTitle: { type: "string", minLength: 1, maxLength: 200, description: "For example «مذاكرة HVAC»." },
          eventDate: { type: "string", format: "date", description: "YYYY-MM-DD in Cairo." },
          eventTime: { type: "string", minLength: 5, maxLength: 5, description: "HH:MM, 24-hour, Cairo." },
          email,
          fullName,
          duration: { type: "integer", enum: [60], description: "Minutes; always 60." },
          timezone: { type: "string", enum: ["Africa/Cairo"] },
        },
        required: ["eventTitle", "eventDate", "eventTime", "email", "fullName", "duration", "timezone"],
      },
      timeoutMs: 30_000,
    },
    {
      kind: "http",
      // Live in production without a person to approve; ADR-128 keeps it as it was.
      approval: "never",
      name: "email_quiz_result",
      description:
        "E-mails the trainee his finished quiz and score. Only after the quiz ended and he confirmed the address.",
      method: "POST",
      url: webhooks.quizEmail,
      input: {
        type: "object",
        properties: {
          quizContent: {
            type: "string",
            minLength: 1,
            maxLength: 20000,
            description: "Every question with his answer, the correct answer and the explanation.",
          },
          quizTopic: { type: "string", minLength: 1, maxLength: 200 },
          quizScore: { type: "string", minLength: 3, maxLength: 5, description: "Correct/total, for example 4/5." },
          email,
          fullName,
          courseName,
        },
        required: ["quizContent", "quizTopic", "quizScore", "email", "fullName", "courseName"],
      },
      timeoutMs: 30_000,
    },
    {
      kind: "code",
      // Live in production without a person to approve; ADR-128 keeps it as it was.
      approval: "never",
      name: "cairo_now",
      description: "Today's date, weekday and current time in Cairo. Call it before working out any reminder date.",
      source: CAIRO_NOW_SOURCE,
      input: { type: "object", properties: {} },
    },
    {
      kind: "handoff",
      name: "handoff_to_staff",
      description:
        "Hands the conversation to Engosoft's team (complaints and sales). The reason starts with «شكوى:» or «مبيعات:», which routes it; the summary is what the staff member reads first in Chatwoot.",
    },
  ];
  return tools as ToolSpec[];
}

/** The agent document Majed is published as. Throws if the spec would not validate. */
export function buildMajedSpec(options: MajedOptions): AgentSpec {
  if (!options.instructions.includes(CATALOGUE_SLOT))
    throw new Error(`The instructions need a ${CATALOGUE_SLOT} line where the catalogue index goes`);
  const instructions = options.instructions.replace(CATALOGUE_SLOT, options.catalogueIndex.trim());
  const input: AgentSpecInput = {
    specVersion: 1,
    name: "ماجد",
    summary: "Engosoft's website assistant: closes course sales for visitors and coaches enrolled trainees.",
    appearance: { icon: "graduation-cap", color: "ai" },
    // `auto`: the instructions decide (formal Arabic, English for English); `ar` would add a
    // platform line asking for the user's dialect, which Engosoft does not want.
    language: "auto",
    instructions,
    // The bridge's own welcome greets on open (with its four buttons), as it does today.
    greeting: "",
    model: {
      id: chatModel(options.model ?? MAJED_MODEL),
      fallbacks: [MAJED_FALLBACK],
      reasoning: options.reasoning ?? "low",
    },
    knowledge: [
      {
        kbId: options.kbId,
        name: "engosoft",
        description:
          "Engosoft's course records (description, content, audience, duration, promo and review video links), instructor bios and company facts (branches, contact numbers, hours, accreditations). Not for prices.",
        topK: 5,
        autoRetrieve: false,
        cards: false,
      },
    ],
    tools: majedTools(options.webhooks),
    limits: { modelCalls: 6, toolCalls: 6, turnSeconds: 90 },
    starters: ["أبحث عن دورة تناسبني", "مجالات التدريب", "ما الدورات المجانية؟"],
  };
  return AgentSpecSchema.parse(input);
}

import {
  AppError,
  EmailDocumentInput,
  EmailInviteInput,
  type EmailRecipient,
  type Json,
  parseConnectorFixed,
} from "@wakeel/contracts";
import type { MailMessage } from "./mail";

/**
 * What the e-mail cards send (ADR-130 §2). The model gives text; every tag here is ours and every
 * value is escaped, so nothing a customer or a model writes becomes markup. The whole document is in
 * the message body as well as in the file, for people reading on a phone.
 */

export const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ARABIC = /[\u0600-\u06ff]/;
export const isArabic = (value: string): boolean => ARABIC.test(value);

/** Lines stay lines, `**bold**` is bold and a leading dash is a bullet; nothing else is markup. */
function paragraphs(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
      const body = escapeHtml(bullet?.[1] ?? line).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
      return body.trim() ? `<p style="margin:4px 0">${bullet ? "• " : ""}${body}</p>` : "<br>";
    })
    .join("\n");
}

const MARK = {
  correct: { ar: "إجابة صحيحة", en: "Correct", line: "#2e7d32", fill: "#eaf5ea" },
  incorrect: { ar: "إجابة غير صحيحة", en: "Not correct", line: "#c62828", fill: "#fdecea" },
} as const;

/** The day as a person reads it, in the reader's language. */
const day = (now: Date, arabic: boolean, timeZone: string) =>
  new Intl.DateTimeFormat(arabic ? "ar-EG" : "en-GB", { dateStyle: "long", timeZone }).format(now);

function documentHtml(input: EmailDocumentInput, arabic: boolean, date: string): string {
  const parts = input.sections.map((s) => {
    const mark = s.mark ? MARK[s.mark] : undefined;
    const line = mark?.line ?? "#c9ced6";
    return [
      `<div style="border-${arabic ? "right" : "left"}:4px solid ${line};background:${mark?.fill ?? "#f6f7f9"};padding:10px 14px;margin:12px 0">`,
      s.heading ? `<p style="margin:0 0 6px"><b>${escapeHtml(s.heading)}</b></p>` : "",
      paragraphs(s.text),
      mark ? `<p style="margin:6px 0 0;color:${mark.line}"><b>${arabic ? mark.ar : mark.en}</b></p>` : "",
      "</div>",
    ].join("");
  });
  return [
    `<h1 style="font-size:20px;margin:0 0 6px">${escapeHtml(input.title)}</h1>`,
    `<p style="margin:0 0 14px;color:#5b6472">${escapeHtml(date)}</p>`,
    input.summary ? `<div style="font-size:16px">${paragraphs(input.summary)}</div>` : "",
    ...parts,
  ].join("\n");
}

const page = (body: string, arabic: boolean, office = false) =>
  `<!DOCTYPE html><html${office ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"' : ""} lang="${arabic ? "ar" : "en"}" dir="${arabic ? "rtl" : "ltr"}"><head><meta charset="utf-8"></head><body style="font-family:Arial,Tahoma,sans-serif;font-size:14px;line-height:1.7;color:#1f2733;text-align:${arabic ? "right" : "left"}">${body}</body></html>`;

function documentText(input: EmailDocumentInput, arabic: boolean, date: string): string {
  const parts = input.sections.map((s) =>
    [s.heading, s.text, s.mark ? MARK[s.mark][arabic ? "ar" : "en"] : undefined].filter(Boolean).join("\n"),
  );
  return [input.title, date, input.summary, ...parts].filter(Boolean).join("\n\n");
}

/** A name every system accepts: letters and digits of any script, no path or reserved character. */
const fileName = (title: string) =>
  `${
    title
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "document"
  }.doc`;

type Content = Omit<MailMessage, "from" | "to">;

export function documentMail(input: EmailDocumentInput, now: Date, timeZone = "Africa/Cairo"): Content {
  const arabic = isArabic(input.title + (input.sections[0]?.text ?? ""));
  const date = day(now, arabic, timeZone);
  const body = documentHtml(input, arabic, date);
  return {
    subject: input.title,
    text: documentText(input, arabic, date),
    html: page(body, arabic),
    attachment: {
      fileName: fileName(input.title),
      contentType: "application/msword",
      content: Buffer.from(`\ufeff${page(body, arabic, true)}`, "utf8").toString("base64"),
    },
  };
}

/** Minutes the zone is ahead of UTC at an instant, summer time included. */
function offsetMinutes(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(at));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute")) - at) / 60_000);
}

/** The instant of a wall-clock time in a zone, or undefined when that date or time does not exist there. */
export function instantOf(date: string, time: string, timeZone: string): Date | undefined {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall) || new Date(wall).toISOString().slice(0, 10) !== date) return undefined;
  // The first guess can sit on the other side of a clock change; the second uses its real offset.
  const guess = wall - offsetMinutes(wall, timeZone) * 60_000;
  const at = wall - offsetMinutes(guess, timeZone) * 60_000;
  return at + offsetMinutes(at, timeZone) * 60_000 === wall ? new Date(at) : undefined;
}

const icsText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/([,;])/g, "\\$1")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is removed.
    .replace(/[\u0000-\u001f]/g, "");

/** RFC 5545 §3.1: lines of at most 75 octets, never cut inside a character. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > 74) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  return [...out, current].join("\r\n ");
}

const stamp = (at: Date) => at.toISOString().replace(/[-:]|\.\d{3}/g, "");

export function inviteMail(
  input: EmailInviteInput,
  options: { from: string; to: string; timeZone: string; minutes: number; uid: string; now: Date },
): Content {
  const start = instantOf(input.date, input.time, options.timeZone);
  if (!start || start.getTime() <= options.now.getTime())
    throw new AppError("validation_failed", {}, { detail: "Use a date and time that exist and are still to come." });
  const end = new Date(start.getTime() + (input.minutes ?? options.minutes) * 60_000);
  const arabic = isArabic(input.title);
  const when = new Intl.DateTimeFormat(arabic ? "ar-EG" : "en-GB", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: options.timeZone,
  }).format(start);
  const description = input.description ?? "";
  const invite = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Wakeelk//Agent//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${options.uid}@wakeelk.org`,
    `DTSTAMP:${stamp(options.now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(input.title)}`,
    ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
    `ORGANIZER:mailto:${options.from}`,
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${options.to}`,
    "SEQUENCE:0",
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n");
  return {
    subject: input.title,
    text: [input.title, when, description].filter(Boolean).join("\n\n"),
    html: page(
      `<h1 style="font-size:20px;margin:0 0 6px">${escapeHtml(input.title)}</h1><p><b>${escapeHtml(when)}</b></p>${description ? paragraphs(description) : ""}`,
      arabic,
    ),
    invite: `${invite}\r\n`,
  };
}

/** One line of an alert: a label and what the conversation says. */
export interface AlertRow {
  label: string;
  value: string | undefined;
}

export function alertMail(input: {
  subject: string;
  rows: readonly AlertRow[];
  link?: { label: string; url: string };
}): Content {
  const arabic = isArabic(input.subject);
  const rows = input.rows.flatMap((r) => (r.value ? [{ label: r.label, value: r.value }] : []));
  const table = rows
    .map(
      (r) =>
        `<tr><td style="padding:6px 0;padding-inline-end:16px;color:#5b6472;vertical-align:top;white-space:nowrap">${escapeHtml(r.label)}</td><td style="padding:6px 0" dir="auto">${escapeHtml(r.value).replace(/\n/g, "<br>")}</td></tr>`,
    )
    .join("");
  const link = input.link
    ? `<p style="margin:16px 0 0"><a href="${escapeHtml(input.link.url)}">${escapeHtml(input.link.label)}</a></p>`
    : "";
  return {
    subject: input.subject,
    text: [input.subject, ...rows.map((r) => `${r.label}: ${r.value}`), ...(input.link ? [input.link.url] : [])].join(
      "\n",
    ),
    html: page(
      `<h1 style="font-size:18px;margin:0 0 10px">${escapeHtml(input.subject)}</h1><table style="border-collapse:collapse">${table}</table>${link}`,
      arabic,
    ),
  };
}

export interface PreparedEmail {
  /** The address the customer typed, when the card allows one. */
  given?: string;
  build(options: { from: string; to: string; uid: string; now: Date }): Content;
  result(to: string): Json;
}

/** Checks the card and the model's input before a credential is opened or a send is claimed. */
export function prepareEmailAction(
  spec: { action: string; fixed: Record<string, Json> },
  input: unknown,
): PreparedEmail {
  const fixed = parseConnectorFixed("email", spec.action, spec.fixed);
  if (!fixed.success)
    throw new AppError("validation_failed", {}, { detail: "Choose a connector action supported by this provider." });
  const recipient = fixed.data["recipient"] as EmailRecipient;
  const allow = (email: string | undefined) => {
    if (email !== undefined && recipient !== "given")
      throw new AppError("validation_failed", {}, { detail: "This card only writes to the address on the account." });
    return email === undefined ? {} : { given: email };
  };
  if (spec.action === "send_document") {
    const document = EmailDocumentInput.parse(input);
    return {
      ...allow(document.email),
      build: ({ now }) => documentMail(document, now),
      result: (to) => ({ sent: true, to, file: "Word document" }),
    };
  }
  const invite = EmailInviteInput.parse(input);
  const timeZone = String(fixed.data["timeZone"]);
  const minutes = Number(fixed.data["minutes"]);
  return {
    ...allow(invite.email),
    build: (o) => inviteMail(invite, { ...o, timeZone, minutes }),
    result: (to) => ({ sent: true, to, date: invite.date, time: invite.time, timeZone }),
  };
}

import type { TranscriptEntry } from "@wakeel/ui";

/**
 * How one answer of the bot is laid out on the demo page, kept apart from React so it can be tested
 * alone. An answer is a run of the bot's messages with nothing of the visitor's between them.
 */

/** A message from the bot, or text it is still writing. */
export const isBot = (e: TranscriptEntry | undefined): boolean =>
  e !== undefined && (e.kind === "partial" || (e.kind === "message" && e.direction === "out"));

type Payload = { type: string; text?: string; title?: string; subtitle?: string; caption?: string; alt?: string };

/**
 * Where a message sits in its answer: pictures first, so the course shows before its details;
 * everything else in the order the bot wrote it. Questions are not moved: text written after one
 * ("what is your name?") would then read before it.
 */
function rank(e: TranscriptEntry): number {
  if (e.kind === "partial") return e.image ? 0 : 1;
  return e.kind === "message" && (e.payload as Payload).type === "image" ? 0 : 1;
}

/** The transcript with each answer in reading order (see `rank`); a stable sort inside each answer. */
export function orderAnswers(items: readonly TranscriptEntry[]): TranscriptEntry[] {
  const out: TranscriptEntry[] = [];
  let run: TranscriptEntry[] = [];
  const flush = () => {
    out.push(
      ...run
        .map((e, i) => ({ e, i }))
        .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
        .map(({ e }) => e),
    );
    run = [];
  };
  for (const e of items) {
    if (isBot(e)) run.push(e);
    else {
      flush();
      out.push(e);
    }
  }
  flush();
  return out;
}

/** The positions of the answer that ends at `end`: back to the first bot entry of the run. */
export function answerAt(items: readonly TranscriptEntry[], end: number): TranscriptEntry[] {
  let start = end;
  while (start > 0 && isBot(items[start - 1])) start--;
  return items.slice(start, end + 1);
}

/**
 * Markdown as the words a person would paste: no `**`, no `#`, links as "label (address)", bullets as
 * "•", and no citation tokens. Copying an answer used to paste the asterisks with it.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/\s*\[\[c\d+\]\]/g, "")
    .replace(/!\[([^\]\n]*)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+|tel:[^)\s]+)\)/g, (_m, label: string, href: string) =>
      label === href ? href : `${label} (${href})`,
    )
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,،؛؟!?:]|$)/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^#{1,3} +/gm, "")
    .replace(/^[-*] +/gm, "• ")
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*(\n|$)/gm, "")
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_m, row: string) =>
      row
        .split("|")
        .map((c) => c.trim())
        .join(" | "),
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The words of one message, for copying and quoting: text, a card's title and lines, an image's caption. */
export function messageText(payload: unknown): string {
  const p = payload as Payload & { items?: unknown[] };
  if (p.type === "text" || p.type === "choice" || p.type === "dropdown") return plainText(p.text ?? "");
  if (p.type === "card") {
    // A page card (ADR-093) keeps its link when copied: the address is what the person wants.
    const page = p as Payload & { source?: { kind?: string }; actions?: { type?: string; value?: string }[] };
    const link = page.source?.kind === "kb_page" ? page.actions?.find((a) => a.type === "url")?.value : undefined;
    return [p.title, p.subtitle, link].filter(Boolean).join("\n").trim();
  }
  if (p.type === "image") return (p.caption ?? "").trim();
  if (p.type === "carousel")
    return (p.items ?? [])
      .map((i) => messageText({ ...(i as object), type: "card" }))
      .filter(Boolean)
      .join("\n\n");
  return "";
}

/** The words of a whole answer, in the order it is shown. */
export function answerText(entries: readonly TranscriptEntry[]): string {
  return entries
    .map((e) => (e.kind === "message" ? messageText(e.payload) : ""))
    .filter((t) => t !== "")
    .join("\n\n");
}

/**
 * Copies `text`. The Clipboard API first; where a phone's in-app browser lacks it or refuses it, the
 * older select-and-copy, which works inside the same tap. True when either worked.
 */
export async function copyText(text: string, doc: Document = document): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (permission, insecure context): try the older way below.
  }
  const area = doc.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  // Out of sight; read-only so a phone does not open its keyboard for it.
  area.className = "sr-only";
  doc.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    return doc.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

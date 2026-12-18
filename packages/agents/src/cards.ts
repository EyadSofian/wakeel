import { type CardBody, isShowablePage, MAX_PAGE_CARDS, type ShowablePage } from "@wakeel/contracts";
import type { KnowledgeHit } from "./ports";

/**
 * Page cards (ADR-093 §2, §4). A passage from a page with a picture carries a short code; the model
 * writes `[[card:CODE]]` where the page belongs; the runtime takes the tag out of the text and turns
 * the code into a card. A card is built only from a page this turn's own searches returned, which
 * already passed the bot boundary, the workspace's RLS and the caller's access groups. The model
 * never writes an address: a link or picture outside the knowledge base cannot appear.
 */

/** A document's card code: the end of its id, the same in every turn. */
export function cardCode(documentId: string): string {
  return documentId.slice(-6).toLowerCase();
}

/** `[[card:CODE]]`. */
const TAG = /\[\[card:([0-9a-z]{1,16})\]\]/gi;
/** The longest a tag can be; a held-back `[[` longer than this is not a tag. */
const MAX_TAG = 26;

export interface CardLedger {
  /**
   * Records a search's hits and returns, per hit, its card code or undefined when the page cannot be
   * shown (no page, no picture, no title, or cards are off for this knowledge entry). With `price`
   * false the cards leave out the page's price (ADR-122).
   */
  offer(hits: readonly KnowledgeHit[], enabled: boolean, price?: boolean): (string | undefined)[];
  /** The card for a code, or undefined when this turn's hits did not offer it. */
  resolve(code: string): CardBody | undefined;
  /** Codes the model wrote that resolved to nothing, for the trace. */
  dropped(): string[];
  /** ADR-120 §2: records an image a tool made this turn and returns the code the model writes. */
  offerImage(card: CardBody): string;
}

export function createCardLedger(): CardLedger {
  const pages = new Map<string, { documentId: string; page: ShowablePage; price: boolean }>();
  // A picture two different pages share is the site's default image (a logo or banner): not a card.
  const byImage = new Map<string, Set<string>>();
  const dropped: string[] = [];
  const generic = (image: string) => (byImage.get(image)?.size ?? 0) > 1;
  const images = new Map<string, CardBody>();
  return {
    offerImage(card) {
      const code = `img${images.size + 1}`;
      images.set(code, card);
      return code;
    },
    offer(hits, enabled, price = true) {
      return hits.map((hit) => {
        if (!enabled || !hit.documentId || !isShowablePage(hit.page)) return undefined;
        const code = cardCode(hit.documentId);
        const existing = pages.get(code);
        // Two documents with the same code in one turn: neither is offered, so no card is ambiguous.
        if (existing && existing.documentId !== hit.documentId) {
          pages.delete(code);
          dropped.push(code);
          return undefined;
        }
        pages.set(code, { documentId: hit.documentId, page: hit.page, price });
        const seen = byImage.get(hit.page.image) ?? new Set<string>();
        seen.add(hit.documentId);
        byImage.set(hit.page.image, seen);
        return generic(hit.page.image) ? undefined : code;
      });
    },
    resolve(code) {
      const image = images.get(code.toLowerCase());
      if (image) return image;
      const found = pages.get(code.toLowerCase());
      if (!found || generic(found.page.image)) {
        dropped.push(code);
        return undefined;
      }
      return pageCard(found.documentId, found.page, { price: found.price });
    },
    dropped: () => [...dropped],
  };
}

/**
 * ADR-093 §3: a page as a card: picture, title, one short line, and its site's name as the link.
 * `price: false` (ADR-122) leaves the page's price out of the line, for a business that never states
 * prices in chat.
 */
export function pageCard(documentId: string, page: ShowablePage, opts: { price?: boolean } = {}): CardBody {
  const subtitle = shortLine(opts.price === false ? { ...page, price: undefined } : page);
  return {
    title: clip(page.title, 120),
    ...(subtitle ? { subtitle } : {}),
    imageUrl: page.image,
    actions: [{ type: "url", label: clip(linkLabel(page), 80), value: page.url }],
    source: { kind: "kb_page", documentId },
  };
}

function linkLabel(page: ShowablePage): string {
  try {
    return new URL(page.url).hostname.replace(/^www\./, "");
  } catch {
    return page.siteName ?? page.url;
  }
}

/** The price (with the date after it), else the date, else the description cut at a word. */
function shortLine(page: ShowablePage): string | undefined {
  const price = page.price ? [amount(page.price.amount), page.price.currency].filter(Boolean).join(" ") : undefined;
  if (price) return page.startDate ? `${price} · ${page.startDate}` : price;
  if (page.startDate) return page.startDate;
  return page.description ? clip(page.description, 140) : undefined;
}

/** "12500" → "12,500", "3499.00" → "3,499"; anything already formatted stays as the page wrote it. */
function amount(raw: string): string {
  if (!/^\d+(\.\d+)?$/.test(raw)) return raw;
  const n = Number(raw);
  return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : raw;
}

function clip(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

/** The text without card tags, exactly as the streamed text shows it, and the codes in order. */
export function stripCardTags(text: string): { text: string; codes: string[] } {
  const filter = createTagFilter();
  const { text: shown, codes } = filter.push(text);
  return { text: (shown + filter.end()).replace(/\n{3,}/g, "\n\n"), codes };
}

/** Up to `MAX_PAGE_CARDS` cards for the codes, each page once (by document and by address). */
export function cardsFor(codes: readonly string[], ledger: CardLedger): CardBody[] {
  const cards: CardBody[] = [];
  const seen = new Set<string>();
  for (const code of codes) {
    if (cards.length >= MAX_PAGE_CARDS) break;
    const card = ledger.resolve(code);
    if (!card) continue;
    const doc = card.source?.documentId ?? card.imageUrl ?? "";
    const url = card.actions[0]?.value ?? "";
    if (seen.has(doc) || seen.has(url)) continue;
    seen.add(doc);
    seen.add(url);
    cards.push(card);
  }
  return cards;
}

/**
 * Takes card tags out of a stream of text pieces (ADR-093 §4). Text that might be the start of a tag
 * is held back until it completes or proves not to be one, so the reader never sees `[[card:`.
 */
export interface TagFilter {
  /** The next piece of model text; returns what can be shown now and the codes completed by it. */
  push(piece: string): { text: string; codes: string[] };
  /** The end of the stream: whatever was held back, as text. */
  end(): string;
}

export function createTagFilter(): TagFilter {
  let held = "";
  let lastChar = "\n";
  // A tag alone on its line also takes the line break after it, which may come in a later piece.
  let dropNewline = false;
  const emit = (piece: string, out: string[]) => {
    let p = piece;
    if (dropNewline && p.length > 0) {
      if (/^[ \t]*$/.test(p)) return;
      p = p.replace(/^[ \t]*\r?\n?/, "");
      dropNewline = false;
    }
    if (p.length === 0) return;
    out.push(p);
    lastChar = p.at(-1) ?? lastChar;
  };
  return {
    push(piece) {
      const input = held + piece;
      held = "";
      const out: string[] = [];
      const codes: string[] = [];
      let pos = 0;
      for (const m of input.matchAll(TAG)) {
        const at = m.index ?? 0;
        emit(input.slice(pos, at), out);
        // Spaces before a tag go with it.
        const last = out.length - 1;
        if (last >= 0) out[last] = (out[last] as string).replace(/[ \t]+$/, "");
        const joined = out.join("");
        const atLineStart = joined.length > 0 ? joined.endsWith("\n") : lastChar === "\n";
        codes.push((m[1] as string).toLowerCase());
        if (atLineStart) dropNewline = true;
        pos = at + m[0].length;
      }
      let rest = input.slice(pos);
      // Hold back an unfinished tag: the earliest `[` within reach of the end that could still become one.
      let cutAt = rest.length;
      for (let i = Math.max(0, rest.length - MAX_TAG); i < rest.length; i++) {
        if (rest[i] === "[" && couldBeTag(rest.slice(i))) {
          cutAt = i;
          break;
        }
      }
      // Spaces at the end are held too: they belong to a tag if one follows (and are invisible meanwhile).
      while (cutAt > 0 && (rest[cutAt - 1] === " " || rest[cutAt - 1] === "\t")) cutAt--;
      held = rest.slice(cutAt);
      rest = rest.slice(0, cutAt);
      emit(rest, out);
      return { text: out.join(""), codes };
    },
    end() {
      const rest = held;
      held = "";
      dropNewline = false;
      return rest;
    },
  };
}

/** Whether `s` is a prefix of some `[[card:CODE]]`. */
function couldBeTag(s: string): boolean {
  const target = "[[card:";
  if (s.length <= target.length) return target.toLowerCase().startsWith(s.toLowerCase());
  return s.toLowerCase().startsWith(target) && /^[0-9a-z]*\]?$/i.test(s.slice(target.length));
}

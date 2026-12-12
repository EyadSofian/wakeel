import { Check, ExternalLink, Route } from "lucide-react";
import { memo, type ReactNode, useMemo } from "react";
import { type MdAlign, type MdBlock, type MdInline, parseMarkdown } from "./parse-markdown";

/**
 * Bot markdown as React elements (never HTML). Long tokens and URLs wrap instead of overflowing.
 *
 * `chat` is the customer page's look (ADR-061): a long answer made of labelled lines ("**Content:**
 * …", "**Why it suits you?** …") reads as one panel of sections, list items get a check mark, a link
 * on its own line is a button, and a bare URL shows its site name instead of the whole address.
 */
export const Markdown = memo(function Markdown({ text, look = "studio" }: { text: string; look?: "studio" | "chat" }) {
  // Parsed once per text: a transcript re-renders on every streamed delta (ADR-091), and only the
  // message being written has new text.
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  if (look === "chat") return <ChatMarkdown blocks={blocks} />;
  return <div className="flex flex-col gap-3">{blocks.map((b, i) => block(b, i, "studio"))}</div>;
});

type Look = "studio" | "chat";

function block(b: MdBlock, i: number, look: Look): ReactNode {
  if (b.t === "p")
    return (
      <p key={i} className="break-words">
        {b.c.map((n, j) => inline(n, j, look))}
      </p>
    );
  if (b.t === "h") {
    // Inside a message, so below the page's own headings.
    const H = b.level === 1 ? "h3" : b.level === 2 ? "h4" : "h5";
    return (
      <H key={i} className={`break-words font-semibold text-primary ${b.level === 1 ? "text-heading" : "text-title"}`}>
        {b.c.map((n, j) => inline(n, j, look))}
      </H>
    );
  }
  if (b.t === "table")
    return (
      // A wide table scrolls inside the bubble instead of widening it.
      <div key={i} className="overflow-x-auto rounded-md border border-hairline">
        <table className="w-full border-collapse text-small">
          <thead className="bg-subtle">
            <tr>
              {b.head.map((cell, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity beyond position.
                <th key={j} className={`${CELL} font-medium ${alignClass(b.align[j])}`}>
                  {cell.map((n, k) => inline(n, k, look))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((row, r) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity beyond position.
              <tr key={r}>
                {row.map((cell, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity beyond position.
                  <td key={j} className={`${CELL} align-top break-words ${alignClass(b.align[j])}`}>
                    {cell.map((n, k) => inline(n, k, look))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if (look === "chat") return <ChatList key={i} block={b} />;
  const List = b.t === "ul" ? "ul" : "ol";
  return (
    <List key={i} className={`flex flex-col gap-1 ps-7 break-words ${b.t === "ul" ? "list-disc" : "list-decimal"}`}>
      {b.items.map((item, j) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity beyond position.
        <li key={j}>{item.map((n, k) => inline(n, k, look))}</li>
      ))}
    </List>
  );
}

/** A bulleted list with check marks, a numbered one with numbered tiles. */
function ChatList({ block: b }: { block: Extract<MdBlock, { t: "ul" | "ol" }> }) {
  const List = b.t === "ul" ? "ul" : "ol";
  return (
    <List className="flex flex-col gap-2 break-words">
      {b.items.map((item, j) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity beyond position.
        <li key={j} className="flex items-start gap-3">
          {b.t === "ul" ? (
            <span className="mt-1 flex size-icon-lg shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent-text">
              <Check className="size-icon-sm" strokeWidth={2.25} aria-hidden="true" />
            </span>
          ) : (
            <span className="mt-1 flex size-icon-lg shrink-0 items-center justify-center rounded-full bg-accent-subtle text-micro font-semibold text-accent-text tabular-nums">
              {j + 1}
            </span>
          )}
          <span className="min-w-0 flex-1">{item.map((n, k) => inline(n, k, "chat"))}</span>
        </li>
      ))}
    </List>
  );
}

/* ------------------------------------------------------------------ */
/* The chat look: lines, labelled sections, link buttons               */
/* ------------------------------------------------------------------ */

/** One piece of a chat answer: a line of text, or a block that stays whole (list, table, heading). */
type Piece = { t: "line"; c: MdInline[] } | { t: "block"; b: MdBlock };

/** Paragraphs split at their line breaks, so each "**Label:** …" line can be a section of its own. */
function pieces(blocks: readonly MdBlock[]): Piece[] {
  const out: Piece[] = [];
  for (const b of blocks) {
    if (b.t !== "p") {
      out.push({ t: "block", b });
      continue;
    }
    let line: MdInline[] = [];
    for (const n of b.c) {
      if (n.t === "br") {
        if (line.length > 0) out.push({ t: "line", c: line });
        line = [];
      } else line.push(n);
    }
    if (line.length > 0) out.push({ t: "line", c: line });
  }
  return out;
}

const plain = (c: readonly MdInline[]): string =>
  c.map((n) => (n.t === "text" || n.t === "code" ? n.v : "c" in n ? plain(n.c) : "")).join("");

/** A label ends with ":" or a question mark, inside the bold or right after it. */
const LABEL_END = /[:：?؟]\s*$/;

/** "**Label:** rest" as its label and the rest of the line; undefined when the line has no label. */
function labelled(c: readonly MdInline[]): { label: string; rest: MdInline[] } | undefined {
  const [first, second, ...more] = c;
  if (first?.t !== "strong") return undefined;
  const label = plain(first.c).trim();
  if (LABEL_END.test(label)) return { label: label.replace(LABEL_END, ""), rest: trimStart([second, ...more]) };
  if (second?.t === "text" && /^\s*[:：]/.test(second.v))
    return { label, rest: trimStart([{ t: "text", v: second.v.replace(/^\s*[:：]\s*/, "") }, ...more]) };
  return undefined;
}

function trimStart(c: readonly (MdInline | undefined)[]): MdInline[] {
  const out = c.filter((n): n is MdInline => n !== undefined);
  const head = out[0];
  if (head?.t === "text") {
    const v = head.v.replace(/^\s+/, "");
    return v ? [{ t: "text", v }, ...out.slice(1)] : out.slice(1);
  }
  return out;
}

/** A line that is only a link (and maybe a trailing full stop): shown as a button. */
function linkOnly(c: readonly MdInline[]): Extract<MdInline, { t: "link" }> | undefined {
  const parts = c.filter((n) => !(n.t === "text" && /^[\s.،:]*$/.test(n.v)));
  return parts.length === 1 && parts[0]?.t === "link" ? parts[0] : undefined;
}

type Section = { label: string; body: ReactNode[] };

function ChatMarkdown({ blocks }: { blocks: readonly MdBlock[] }) {
  const all = pieces(blocks);
  const labels = all.filter((p) => p.t === "line" && labelled(p.c)).length;
  const intro: ReactNode[] = [];
  const sections: Section[] = [];
  const links: Extract<MdInline, { t: "link" }>[] = [];
  const outro: ReactNode[] = [];
  // Two or more labelled lines make the answer a panel of sections; fewer stay as plain lines.
  const panel = labels >= 2;
  all.forEach((p, i) => {
    const link = p.t === "line" ? linkOnly(p.c) : undefined;
    if (link) {
      links.push(link);
      return;
    }
    const node =
      p.t === "line" ? (
        // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no identity beyond position.
        <p key={i} className="break-words">
          {p.c.map((n, j) => inline(n, j, "chat"))}
        </p>
      ) : (
        block(p.b, i, "chat")
      );
    const label = panel && p.t === "line" ? labelled(p.c) : undefined;
    if (label) {
      sections.push({
        label: label.label,
        body:
          label.rest.length > 0
            ? [
                // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no identity beyond position.
                <p key={i} className="break-words">
                  {label.rest.map((n, j) => inline(n, j, "chat"))}
                </p>,
              ]
            : [],
      });
      return;
    }
    const current = sections.at(-1);
    if (current && links.length === 0) current.body.push(node);
    else if (sections.length === 0) intro.push(node);
    else outro.push(node);
  });
  // The one bold name in the opening lines (the track or course being recommended) heads the panel.
  const named = all
    .slice(
      0,
      Math.max(
        0,
        all.findIndex((p) => p.t === "line" && labelled(p.c) !== undefined),
      ),
    )
    .flatMap((p) => (p.t === "line" ? p.c.filter((n) => n.t === "strong") : []));
  const headline = sections.length > 0 && named.length === 1 ? plain((named[0] as { c: MdInline[] }).c).trim() : "";
  return (
    <div className="flex flex-col gap-4">
      {intro}
      {sections.length > 0 ? (
        <div className="flex flex-col divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-surface">
          {headline ? (
            <div className="flex items-center gap-4 bg-accent-subtle px-5 py-4">
              <span className="flex size-tile-lg shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent">
                <Route className="size-icon" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <p dir="auto" className="min-w-0 flex-1 text-title font-semibold text-primary">
                {headline}
              </p>
            </div>
          ) : null}
          {sections.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sections have no identity beyond position.
            <section key={i} className="flex flex-col gap-2 px-5 py-4">
              <h4 dir="auto" className="flex items-center gap-2 text-small font-semibold text-accent-text">
                <span className="h-icon-sm w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                {s.label}
              </h4>
              {s.body.length > 0 ? <div className="flex flex-col gap-2 text-primary">{s.body}</div> : null}
            </section>
          ))}
        </div>
      ) : null}
      {outro}
      {links.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {links.map((l) => (
            <LinkButton key={l.href} link={l} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A link on its own line: a button that opens the page. */
function LinkButton({ link }: { link: Extract<MdInline, { t: "link" }> }) {
  const bare = isBare(link);
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex h-control-lg max-w-full items-center gap-2 rounded-full border border-accent-border bg-accent-subtle px-5 text-body font-medium text-accent-text wk-press hover:bg-surface"
    >
      <span dir="auto" className="truncate">
        {bare ? siteName(link.href) : link.c.map((n, j) => inline(n, j, "chat"))}
      </span>
      <ExternalLink className="size-icon-sm shrink-0" strokeWidth={1.75} aria-hidden="true" />
    </a>
  );
}

const isBare = (n: Extract<MdInline, { t: "link" }>) => n.c.length === 1 && n.c[0]?.t === "text" && n.c[0].v === n.href;

/** A URL's site, without "www.": what a reader needs to trust a link, without the long path. */
function siteName(href: string): string {
  try {
    const u = new URL(href);
    return u.protocol === "mailto:" || u.protocol === "tel:"
      ? href.replace(/^[a-z]+:/i, "")
      : u.hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
}

function inline(n: MdInline, i: number, look: Look): ReactNode {
  switch (n.t) {
    case "text":
      return n.v;
    case "br":
      return <br key={i} />;
    case "code":
      return (
        <code key={i} className="rounded-xs bg-muted px-1 font-mono text-code-small">
          {n.v}
        </code>
      );
    case "strong":
      return (
        <strong key={i} className={look === "chat" ? "font-semibold text-primary" : "font-medium"}>
          {n.c.map((c, j) => inline(c, j, look))}
        </strong>
      );
    case "em":
      return <em key={i}>{n.c.map((c, j) => inline(c, j, look))}</em>;
    case "img":
      // Bot-supplied pictures (a course, a post): https only (parse-markdown.ts), lazy, never stretched.
      return (
        <img
          key={i}
          src={n.src}
          alt={n.alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="my-1 block max-h-picker-height w-full max-w-node rounded-md border border-hairline bg-subtle object-cover"
        />
      );
    case "link": {
      const bare = isBare(n);
      if (look === "chat" && bare)
        // Inside a sentence a bare URL shows its site as a small link, so a long address never
        // breaks the line in two.
        return (
          <a
            key={i}
            href={n.href}
            title={n.href}
            dir="ltr"
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="mx-1 inline-flex items-center gap-1 rounded-full bg-accent-subtle px-2 align-baseline text-small font-medium text-accent-text hover:underline"
          >
            {siteName(n.href)}
            <ExternalLink className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
          </a>
        );
      // A bare URL is its own left-to-right run (dir isolates it), so inside Arabic text it stays in
      // one piece and in order instead of being reordered around the line break.
      return (
        <a
          key={i}
          href={n.href}
          {...(bare ? { dir: "ltr" } : {})}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="break-words text-accent-text underline underline-offset-2"
        >
          {n.c.map((c, j) => inline(c, j, look))}
        </a>
      );
    }
  }
}

const CELL = "border-b border-hairline px-3 py-2";

/** The author's column alignment; unaligned columns follow the text direction. */
function alignClass(a: MdAlign | undefined): string {
  return a === "right" ? "text-right" : a === "left" ? "text-left" : a === "center" ? "text-center" : "text-start";
}

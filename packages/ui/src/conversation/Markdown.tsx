import type { ReactNode } from "react";
import { type MdAlign, type MdBlock, type MdInline, parseMarkdown } from "./parse-markdown";

/** Bot markdown as React elements (never HTML). Long tokens and URLs wrap instead of overflowing. */
export function Markdown({ text }: { text: string }) {
  return <div className="flex flex-col gap-3">{parseMarkdown(text).map(block)}</div>;
}

function block(b: MdBlock, i: number): ReactNode {
  if (b.t === "p")
    return (
      <p key={i} className="break-words">
        {b.c.map(inline)}
      </p>
    );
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
                  {cell.map(inline)}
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
                    {cell.map(inline)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  const List = b.t === "ul" ? "ul" : "ol";
  return (
    <List key={i} className={`flex flex-col gap-1 ps-7 break-words ${b.t === "ul" ? "list-disc" : "list-decimal"}`}>
      {b.items.map((item, j) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity beyond position.
        <li key={j}>{item.map(inline)}</li>
      ))}
    </List>
  );
}

function inline(n: MdInline, i: number): ReactNode {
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
        <strong key={i} className="font-medium">
          {n.c.map(inline)}
        </strong>
      );
    case "em":
      return <em key={i}>{n.c.map(inline)}</em>;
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
      // A bare URL is its own left-to-right run (dir isolates it), so inside Arabic text it stays in
      // one piece and in order instead of being reordered around the line break.
      const bare = n.c.length === 1 && n.c[0]?.t === "text" && n.c[0].v === n.href;
      return (
        <a
          key={i}
          href={n.href}
          {...(bare ? { dir: "ltr" } : {})}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="break-words text-accent-text underline underline-offset-2"
        >
          {n.c.map(inline)}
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

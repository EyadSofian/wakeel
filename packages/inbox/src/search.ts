import { normalizeArabic } from "@wakeel/retrieval/arabic";
import { normalisePhone } from "./phone";

/**
 * The text a contact is searched by. The same function builds the stored `search_text` and the query
 * (CLAUDE.md §11), so Arabic spellings (أ/إ/آ, ة/ه, ى/ي, tashkeel, tatweel) and Arabic-Indic digits
 * match whichever way they were typed.
 */
export function contactSearchText(parts: {
  displayName: string;
  phone?: string | null;
  email?: string | null;
}): string {
  const tokens = [normalizeArabic(parts.displayName)];
  if (parts.phone) {
    const e164 = normalisePhone(parts.phone);
    tokens.push((e164 ?? parts.phone).replace(/\D/g, ""));
  }
  if (parts.email) tokens.push(parts.email.toLowerCase());
  return tokens.filter((t) => t !== "").join(" ");
}

/** The query side of `contactSearchText`: a number typed in any script becomes digits. */
export function searchQuery(raw: string): string {
  const text = normalizeArabic(raw.trim());
  const digits = normalisePhone(raw)?.replace(/\D/g, "");
  return digits ?? text;
}

/**
 * A one-line preview that never cuts a surrogate pair or a combining sequence in half, and never
 * runs past `max` characters. Whitespace (including newlines) collapses to one space.
 */
export function previewText(body: string | null | undefined, max = 300): string | null {
  if (body === null || body === undefined) return null;
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat === "") return null;
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  return `${chars.slice(0, max - 1).join("")}…`;
}

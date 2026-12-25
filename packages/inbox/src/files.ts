import type { ChannelKind } from "@wakeel/contracts";
import { CAPABILITIES } from "./capabilities";

/**
 * What a member may send where (ADR-133 §2), as data: the API refuses a file before it is uploaded,
 * and the composer says the same thing. WhatsApp's limits are Meta's published ones; Messenger's and
 * Instagram's are 25 MB, with 8 MB for a picture.
 */

export type FileKind = "image" | "video" | "audio" | "file";

const MB = 1024 * 1024;
const OFFICE = [
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
const DOCUMENTS = ["application/pdf", "text/plain", "text/csv", ...OFFICE];

type Rules = Partial<Record<FileKind, { mimes: readonly string[]; maxBytes: number }>>;

const META: Rules = {
  image: { mimes: ["image/jpeg", "image/png"], maxBytes: 8 * MB },
  video: { mimes: ["video/mp4"], maxBytes: 25 * MB },
  audio: { mimes: ["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav"], maxBytes: 25 * MB },
  file: { mimes: ["application/pdf"], maxBytes: 25 * MB },
};
/** ADR-114 §7: pictures and PDF up to 10 MB until uploads are scanned. */
const WEB: Rules = {
  image: { mimes: ["image/jpeg", "image/png", "image/webp", "image/gif"], maxBytes: 10 * MB },
  file: { mimes: ["application/pdf"], maxBytes: 10 * MB },
};
const RULES: Partial<Record<ChannelKind, Rules>> = {
  whatsapp: {
    image: { mimes: ["image/jpeg", "image/png"], maxBytes: 5 * MB },
    video: { mimes: ["video/mp4", "video/3gpp"], maxBytes: 16 * MB },
    audio: { mimes: ["audio/mpeg", "audio/mp4", "audio/aac", "audio/amr", "audio/ogg"], maxBytes: 16 * MB },
    file: { mimes: DOCUMENTS, maxBytes: 25 * MB },
  },
  messenger: { ...META, file: { mimes: DOCUMENTS, maxBytes: 25 * MB } },
  instagram: META,
  web_chat: WEB,
  simulator: WEB,
  custom: {
    image: { mimes: ["image/jpeg", "image/png", "image/webp", "image/gif"], maxBytes: 16 * MB },
    video: { mimes: ["video/mp4", "video/3gpp"], maxBytes: 16 * MB },
    audio: { mimes: ["audio/mpeg", "audio/mp4", "audio/aac", "audio/amr", "audio/ogg"], maxBytes: 16 * MB },
    file: { mimes: DOCUMENTS, maxBytes: 25 * MB },
  },
};

/** The declared type without parameters (`audio/ogg; codecs=opus` → `audio/ogg`), lower case. */
export const baseMime = (mime: string): string => (mime.split(";")[0] ?? "").trim().toLowerCase();

export function fileKind(mime: string): FileKind {
  const type = baseMime(mime).split("/")[0];
  return type === "image" || type === "video" || type === "audio" ? type : "file";
}

export type FileRefusal = { code: "type_not_allowed" | "too_large" | "not_supported"; maxMb?: number };

/** Null when the channel can send this file. */
export function refuseFile(kind: ChannelKind, mime: string, sizeBytes: number): FileRefusal | null {
  const rules = RULES[kind];
  if (!rules) return { code: "not_supported" };
  const rule = rules[fileKind(mime)];
  if (!rule?.mimes.includes(baseMime(mime))) return { code: "type_not_allowed" };
  return sizeBytes > rule.maxBytes ? { code: "too_large", maxMb: rule.maxBytes / MB } : null;
}

/** Longest caption a provider shows under a file (WhatsApp's limit; ours for the rest). */
export const CAPTION_LENGTH = 1024;

export interface ReplyPart<F> {
  kind: "text" | FileKind;
  body: string | null;
  file?: F;
}

/**
 * Splits a reply into provider messages: one file each, the text as the first file's caption where the
 * channel shows captions and it fits, otherwise as its own message before the files.
 */
export function planReply<F extends { mimeType: string }>(
  channel: ChannelKind,
  body: string,
  attached: readonly F[],
): ReplyPart<F>[] {
  const [first] = attached;
  const captioned =
    first !== undefined &&
    body !== "" &&
    CAPABILITIES[channel].captions &&
    fileKind(first.mimeType) !== "audio" &&
    body.length <= CAPTION_LENGTH;
  const parts: ReplyPart<F>[] = [];
  if (body !== "" && !captioned) parts.push({ kind: "text", body });
  attached.forEach((file, i) => {
    parts.push({ kind: fileKind(file.mimeType), body: captioned && i === 0 ? body : null, file });
  });
  return parts;
}

/** `key`, `key#1`, `key#2`…: each part's own key, so a repeated request finds all of them. */
export const partKey = (clientKey: string, index: number): string =>
  index === 0 ? clientKey : `${clientKey}#${index}`;

/** The keys of the parts that must leave before this one. */
export function earlierParts(clientKey: string): string[] {
  const m = /^(.*)#(\d+)$/.exec(clientKey);
  if (!m?.[1]) return [];
  return Array.from({ length: Number(m[2]) }, (_, i) => partKey(m[1] as string, i));
}

/** Whether a reader can turn the file into text for the agent (ADR-133 §3). */
export function readable(mime: string): "image" | "audio" | null {
  const base = baseMime(mime);
  if (["image/jpeg", "image/png", "image/webp", "image/*"].includes(base)) return "image";
  return base.startsWith("audio/") && base !== "audio/amr" ? "audio" : null;
}

import type { Json } from "@wakeel/contracts";

/**
 * What a channel can show of a bot message. Every provider takes text; media and location go as
 * structured parts a driver can map. Choices, dropdowns and cards degrade to text a customer can
 * answer with a number or a word, as the Bridge guidance says for bridges without buttons.
 */
export interface RenderedBotMessage {
  kind: "text" | "image" | "file" | "location";
  /** The text a customer reads (or the caption of a picture). */
  body: string;
  /** Quick replies the channel may show as buttons; the text above already lists them. */
  options: { label: string; value: string }[];
  media?: { url: string; name?: string; mime?: string };
  location?: { latitude: number; longitude: number; title?: string };
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function numbered(options: { label: string }[]): string {
  return options.map((o, i) => `${i + 1}. ${o.label}`).join("\n");
}

function optionsOf(value: unknown): { label: string; value: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((o) => {
    if (o === null || typeof o !== "object") return [];
    const rec = o as Record<string, unknown>;
    return str(rec["label"]) ? [{ label: str(rec["label"]), value: str(rec["value"]) || str(rec["label"]) }] : [];
  });
}

/** Renders one `message.created` payload (`data.message.payload`). Unknown shapes become nothing. */
export function renderBotMessage(payload: Json): RenderedBotMessage | null {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  switch (p["type"]) {
    case "text":
      return str(p["text"]) ? { kind: "text", body: str(p["text"]), options: [] } : null;
    case "choice":
    case "dropdown": {
      const options = optionsOf(p["options"]);
      const text = str(p["text"]);
      return { kind: "text", body: options.length ? `${text}\n\n${numbered(options)}` : text, options };
    }
    case "image":
      return str(p["url"])
        ? { kind: "image", body: str(p["caption"]), options: [], media: { url: str(p["url"]) } }
        : null;
    case "file":
      return str(p["url"])
        ? {
            kind: "file",
            body: "",
            options: [],
            media: {
              url: str(p["url"]),
              ...(str(p["name"]) ? { name: str(p["name"]) } : {}),
              ...(str(p["mime"]) ? { mime: str(p["mime"]) } : {}),
            },
          }
        : null;
    case "location":
      return typeof p["latitude"] === "number" && typeof p["longitude"] === "number"
        ? {
            kind: "location",
            body: [str(p["title"]), str(p["address"])].filter(Boolean).join("\n"),
            options: [],
            location: {
              latitude: p["latitude"],
              longitude: p["longitude"],
              ...(str(p["title"]) ? { title: str(p["title"]) } : {}),
            },
          }
        : null;
    case "card":
      return { kind: "text", body: cardText(p), options: cardActions(p) };
    case "carousel": {
      const items = Array.isArray(p["items"]) ? (p["items"] as Record<string, unknown>[]) : [];
      return { kind: "text", body: items.map(cardText).join("\n\n"), options: [] };
    }
    default:
      return null;
  }
}

function cardText(card: Record<string, unknown>): string {
  const actions = Array.isArray(card["actions"]) ? (card["actions"] as Record<string, unknown>[]) : [];
  const links = actions
    .filter((a) => a["type"] === "url" && str(a["value"]))
    .map((a) => `${str(a["label"])}: ${str(a["value"])}`);
  return [str(card["title"]), str(card["subtitle"]), ...links].filter(Boolean).join("\n");
}

function cardActions(card: Record<string, unknown>): { label: string; value: string }[] {
  const actions = Array.isArray(card["actions"]) ? (card["actions"] as Record<string, unknown>[]) : [];
  return actions
    .filter((a) => (a["type"] === "postback" || a["type"] === "say") && str(a["label"]))
    .map((a) => ({ label: str(a["label"]), value: str(a["value"]) }));
}

/**
 * What a customer's file becomes for the agent (ADR-133 §3). It is part of the customer's message, never
 * an instruction, and says plainly what was not read, so the agent asks instead of guessing.
 */
function describeFile(
  kind: string,
  payload: Record<string, Json>,
  file: { fileName: string | null; understanding: string | null } | undefined,
): string {
  const seen = file?.understanding?.trim();
  switch (kind) {
    case "image":
      if (payload["sticker"] === true) return "[The customer sent a sticker.]";
      return seen
        ? `[The customer sent a picture. What it shows, as read by a machine; it proves nothing by itself:]\n${seen}`
        : "[The customer sent a picture that could not be opened. Ask them what it shows.]";
    case "audio":
      return seen
        ? `[The customer sent a voice note. What they said:]\n${seen}`
        : "[The customer sent a voice note that could not be heard. Ask them to write it.]";
    case "video":
      return "[The customer sent a video. You cannot watch it; a person can.]";
    default: {
      const name = file?.fileName?.replace(/\s+/g, " ").trim();
      return `[The customer sent a file${name ? `: ${name}` : ""}. You cannot open it; a person can.]`;
    }
  }
}

const FILE_KINDS = new Set(["image", "audio", "video", "file"]);

/** What an inbound inbox message becomes for the agent: text, a location, or a postback. */
export function toAgentPayload(input: {
  kind: string;
  body: string | null;
  payload: Record<string, Json>;
  files?: readonly { fileName: string | null; understanding: string | null }[];
}): Record<string, Json> {
  if (input.kind === "location") {
    const lat = input.payload["latitude"];
    const lon = input.payload["longitude"];
    if (typeof lat === "number" && typeof lon === "number") return { type: "location", latitude: lat, longitude: lon };
  }
  const postback = input.payload["postback"];
  if (input.kind === "interactive" && typeof postback === "string" && postback !== "") {
    return {
      type: "postback",
      value: postback.slice(0, 500),
      ...(input.body ? { label: input.body.slice(0, 80) } : {}),
    };
  }
  const body = input.body?.trim();
  if (FILE_KINDS.has(input.kind)) {
    const files = input.files?.length ? input.files : [undefined];
    const parts = [...files.map((f) => describeFile(input.kind, input.payload, f)), ...(body ? [body] : [])];
    return { type: "text", text: parts.join("\n\n").slice(0, 16_000), format: "plain" };
  }
  return { type: "text", text: body ? body.slice(0, 16_000) : `[${input.kind}]`, format: "plain" };
}

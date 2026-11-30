import { API_VERSION, type BridgeEvent, type EmulatorStateResponse } from "@wakeel/contracts";
import { RTL_FIXTURES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import {
  applyEvent,
  changedVariables,
  emptyTranscript,
  partialPayload,
  requestFailed,
  startTurn,
  type Transcript,
  userMessage,
} from "./model";
import { SseParser } from "./sse";

const envelope = (seq: number | undefined, turnId = "turn_01m7a256m0a13warwhczsjhx9t") => ({
  id: `evt_01m7a256m0a13warwhczsjhx${String(seq ?? 0).padStart(2, "0")}`,
  apiVersion: API_VERSION,
  createdAt: "2026-11-14T10:00:00.000Z",
  connectionId: "conn_01m7a256m0a13warwhczsjhx9c",
  botId: "bot_01m7a256m0a13warwhczsjhx9b",
  conversation: { id: "conv_01m7a256m0a13warwhczsjhx9v", externalId: "emu-1" },
  user: { id: "eu_01m7a256m0a13warwhczsjhx9u", externalId: "test-user" },
  turnId,
  ephemeral: seq === undefined,
  ...(seq === undefined ? {} : { seq }),
});

const botText = (seq: number, text: string): BridgeEvent => ({
  ...envelope(seq),
  type: "message.created",
  data: {
    message: {
      id: `msg_01m7a256m0a13warwhczsjh${String(seq).padStart(3, "0")}`,
      conversationId: "conv_01m7a256m0a13warwhczsjhx9v",
      seq,
      direction: "out",
      payload: { type: "text", text, format: "markdown" },
      citations: [],
      turnId: "turn_01m7a256m0a13warwhczsjhx9t",
      createdAt: "2026-11-14T10:00:00.000Z",
    },
  },
});

const completed = (status: "completed" | "waiting" | "failed" = "waiting"): BridgeEvent => ({
  ...envelope(9),
  type: "turn.completed",
  data: { status, messageCount: 1, durationMs: 1820 },
});

const run = (events: BridgeEvent[], from: Transcript = startTurn(userMessage(emptyTranscript(), "مرحبا"))) =>
  events.reduce(applyEvent, from);

describe("SseParser", () => {
  test("frames split across chunks, several frames in one chunk, and comments", () => {
    const p = new SseParser();
    expect(p.feed('event: typing\ndata: {"a":')).toEqual([]);
    expect(p.feed('1}\n\n: keep-alive\n\nevent: turn.completed\ndata: {"b":2}\n\n')).toEqual([
      { event: "typing", data: '{"a":1}' },
      { event: "turn.completed", data: '{"b":2}' },
    ]);
  });

  test("CRLF line ends and multi-line data", () => {
    const p = new SseParser();
    expect(p.feed("event: x\r\ndata: one\r\ndata: two\r\n\r\n")).toEqual([{ event: "x", data: "one\ntwo" }]);
  });
});

describe("the emulator transcript", () => {
  test("a user message is shown at once and the turn runs until turn.completed", () => {
    const t = startTurn(userMessage(emptyTranscript(), "عايز أعرف حالة طلبي"));
    expect(t.items.map((i) => i.kind)).toEqual(["message"]);
    expect(t.running).toBe(true);
    const done = run([botText(2, "أكيد. ممكن رقم الطلب؟"), completed()], t);
    expect(done.running).toBe(false);
    expect(done.items.map((i) => i.kind)).toEqual(["message", "message", "footer"]);
    expect(done.items[2]).toMatchObject({ kind: "footer", durationMs: 1820, status: "waiting" });
  });

  test("typing shows only while nothing has arrived; ephemeral typing off hides it", () => {
    const on: BridgeEvent = { ...envelope(undefined), type: "typing", data: { state: "on" } };
    // Ephemeral events have ids of their own too.
    const off: BridgeEvent = {
      ...envelope(undefined),
      id: "evt_01m7a256m0a13warwhczsjhxof",
      type: "typing",
      data: { state: "off" },
    };
    expect(run([on]).typing).toBe(true);
    expect(run([on, botText(2, "أهلاً")]).typing).toBe(false);
    expect(run([on, off]).typing).toBe(false);
  });

  test("the same event twice is applied once (SSE and a retry may both carry it)", () => {
    const e = botText(2, "مرة واحدة");
    expect(run([e, e]).items.filter((i) => i.kind === "message")).toHaveLength(2);
  });

  test("an error event becomes a banner with the code's title and fix", () => {
    const err: BridgeEvent = {
      ...envelope(3),
      type: "error",
      data: { code: "code_timeout", message: "Run code took longer than 10 s", retryable: true },
    };
    const banner = run([err, completed("failed")]).items.find((i) => i.kind === "error");
    expect(banner).toMatchObject({ kind: "error", code: "code_timeout" });
    expect(banner && "title" in banner && banner.title.length).toBeGreaterThan(0);
    expect(banner && "fix" in banner && banner.fix.length).toBeGreaterThan(0);
  });

  test("an unknown error code still shows its message", () => {
    const err: BridgeEvent = {
      ...envelope(3),
      type: "error",
      data: { code: "made_up_code", message: "Something specific", retryable: false },
    };
    expect(run([err]).items.find((i) => i.kind === "error")).toMatchObject({ title: "Something specific" });
  });

  test("handoff and the end of the conversation", () => {
    const handoff: BridgeEvent = {
      ...envelope(3),
      type: "handoff.requested",
      data: { reason: "طلب استرجاع", summary: "", variables: {} },
    };
    const ended: BridgeEvent = { ...envelope(4), type: "conversation.ended", data: { reason: "completed" } };
    const t = run([handoff, ended]);
    expect(t.items.map((i) => i.kind)).toContain("handoff");
    expect(t.items.map((i) => i.kind)).toContain("ended");
    expect(t.status).toBe("ended");
  });

  test("only the newest bot message's buttons are live", () => {
    const choice = (seq: number): BridgeEvent => {
      const e = botText(seq, "اختار") as Extract<BridgeEvent, { type: "message.created" }>;
      return {
        ...e,
        data: {
          message: {
            ...e.data.message,
            payload: { type: "choice", text: "اختار", options: [{ label: "أ", value: "a" }] },
          },
        },
      };
    };
    const t = run([choice(2), completed(), choice(4)]);
    const live = t.items.filter((i) => i.kind === "message" && i.live).map((i) => i.key);
    expect(live).toEqual([t.items.filter((i) => i.kind === "message").at(-1)?.key]);
  });

  test("every bot message of the newest turn keeps its buttons (cards, then text, then choices)", () => {
    const t = run([botText(2, "الكروت"), botText(3, "اختار")]);
    const live = t.items.filter((i) => i.kind === "message" && i.live).map((i) => i.key);
    expect(live).toHaveLength(2);
  });

  test.each(RTL_FIXTURES.map((f) => [f.id, f.text] as const))("RTL fixture %s is kept as sent", (_id, text) => {
    const t = run([botText(2, text)], startTurn(userMessage(emptyTranscript(), text)));
    const texts = t.items.flatMap((i) => (i.kind === "message" && "text" in i.payload ? [i.payload.text] : []));
    expect(texts).toEqual([text, text]);
  });
});

describe("partial reply text (ADR-062)", () => {
  const TURN = "turn_01m7a256m0a13warwhczsjhx9t";
  let n = 0;
  const delta = (key: string, index: number, text: string): BridgeEvent => ({
    ...envelope(undefined),
    id: `evt_01m7a256m0a13warwhczsj${String(++n).padStart(3, "0")}`,
    type: "message.delta",
    data: { key: `${TURN}:${key}`, index, text },
  });
  const running = () => startTurn(userMessage(emptyTranscript(), "بكام البريمافيرا؟"));
  const shown = (t: Transcript) =>
    t.items
      .filter((i) => !(i.kind === "message" && i.direction === "in"))
      .map((i) =>
        i.kind === "partial"
          ? `partial:${i.text}`
          : i.kind === "message"
            ? `message:${(i.payload as { text?: string }).text}`
            : i.kind,
      );

  test("a partial bubble grows in place, hides the typing dots, and the final message takes its place", () => {
    let t = applyEvent(running(), {
      ...envelope(undefined),
      id: "evt_01m7a256m0a13warwhczsjx001",
      type: "typing",
      data: { state: "on" },
    });
    t = applyEvent(t, delta("1:0", 0, "كورس"));
    t = applyEvent(t, delta("1:0", 0, "كورس Primavera P6"));
    expect(shown(t)).toEqual(["partial:كورس Primavera P6"]);
    expect(t.typing).toBe(false);
    t = applyEvent(t, botText(3, "كورس Primavera P6 فيه 3 مستويات"));
    expect(shown(t)).toEqual(["message:كورس Primavera P6 فيه 3 مستويات"]);
  });

  test("two messages: each final message replaces its own partial in order", () => {
    let t = running();
    t = applyEvent(t, delta("1:0", 0, "أهلاً"));
    t = applyEvent(t, delta("1:1", 1, "تحب"));
    t = applyEvent(t, botText(3, "أهلاً بيك"));
    expect(shown(t)).toEqual(["message:أهلاً بيك", "partial:تحب"]);
    t = applyEvent(t, botText(4, "تحب أبعتلك السعر؟"));
    expect(shown(t)).toEqual(["message:أهلاً بيك", "message:تحب أبعتلك السعر؟"]);
  });

  test("a picture's delta shows the picture at once, and its final message takes its place (ADR-070)", () => {
    const url = "https://engosoft.com/web/image/product.template/1109/image_512";
    let t = running();
    t = applyEvent(t, {
      ...envelope(undefined),
      id: "evt_01m7a256m0a13warwhczsjimg1",
      type: "message.delta",
      data: { key: `${TURN}:1:0`, index: 0, text: "", image: { url, alt: "دورة CFM" } },
    });
    t = applyEvent(t, delta("1:1", 1, "دورة CFM"));
    const picture = t.items.find((i) => i.kind === "partial" && i.image);
    expect(picture).toMatchObject({ kind: "partial", image: { url, alt: "دورة CFM" } });
    expect(partialPayload(picture as Extract<typeof picture, { kind: "partial" }>)).toEqual({
      type: "image",
      url,
      alt: "دورة CFM",
    });
    const image = botText(3, "");
    if (image.type !== "message.created") throw new Error("fixture");
    t = applyEvent(t, { ...image, data: { message: { ...image.data.message, payload: { type: "image", url } } } });
    expect(t.items.filter((i) => i.kind !== "message" || i.direction === "out").map((i) => i.kind)).toEqual([
      "message",
      "partial",
    ]);
    t = applyEvent(t, botText(4, "دورة CFM بتجهزك للاختبار"));
    const out = t.items.filter((i) => i.kind === "message" && i.direction === "out");
    expect(out.map((i) => (i.kind === "message" ? i.payload.type : i.kind))).toEqual(["image", "text"]);
    expect(t.items.some((i) => i.kind === "partial")).toBe(false);
  });

  test("a text partial shows its settled text, and an empty one a placeholder", () => {
    expect(partialPayload({ kind: "partial", key: "k", text: "سعر **الكورس" })).toMatchObject({ type: "text" });
    expect(partialPayload({ kind: "partial", key: "k", text: "" })).toEqual({
      type: "text",
      text: "…",
      format: "markdown",
    });
  });

  test("a new attempt drops the previous attempt's partial text", () => {
    let t = running();
    t = applyEvent(t, delta("1:0", 0, "نص اترفض"));
    t = applyEvent(t, delta("2:0", 0, "النص الصح"));
    expect(shown(t)).toEqual(["partial:النص الصح"]);
  });

  test("leftover partial text is removed when the turn completes or the request fails", () => {
    const done = applyEvent(applyEvent(running(), delta("1:0", 0, "نص")), completed("failed"));
    expect(done.items.some((i) => i.kind === "partial")).toBe(false);
    const failed = requestFailed(applyEvent(running(), delta("1:0", 0, "نص")), { title: "x" });
    expect(failed.items.some((i) => i.kind === "partial")).toBe(false);
  });

  test("a delta after the turn ended is ignored", () => {
    const t = applyEvent(applyEvent(running(), completed()), delta("1:0", 0, "متأخر"));
    expect(t.items.some((i) => i.kind === "partial")).toBe(false);
  });
});

describe("changedVariables", () => {
  const snapshot = (values: Record<string, unknown>): EmulatorStateResponse => ({
    conversationId: "conv_01m7a256m0a13warwhczsjhx9v",
    status: "idle",
    variables: Object.entries(values).map(([id, value]) => ({
      id: id as `var_${string}`,
      name: id,
      scope: "conversation",
      type: "string",
      value: value as never,
      sensitive: false,
    })),
    attributes: {},
    stateBytes: 10,
    limitBytes: 262_144,
  });

  test("ids whose value changed or that are new since the last turn", () => {
    expect(
      changedVariables(
        snapshot({ var_a: "1", var_b: { x: 1 } }),
        snapshot({ var_a: "1", var_b: { x: 2 }, var_c: "new" }),
      ),
    ).toEqual(new Set(["var_b", "var_c"]));
    expect(changedVariables(undefined, snapshot({ var_a: "1" }))).toEqual(new Set());
  });
});

describe("waiting words and waiting time (ADR-067)", () => {
  const typing = (activity?: "thinking" | "looking_up", state: "on" | "off" = "on"): BridgeEvent => ({
    ...envelope(undefined),
    type: "typing",
    data: { state, ...(activity ? { activity } : {}) },
  });

  test("the activity follows the server, is kept by a bare typing-on, and clears when the turn ends", () => {
    let t = startTurn(userMessage(emptyTranscript(), "عايز شهادة معتمدة"));
    t = applyEvent(t, { ...typing("thinking"), id: "evt_01m7a256m0a13warwhczsjhxa1" });
    expect(t.activity).toBe("thinking");
    t = applyEvent(t, { ...typing("looking_up"), id: "evt_01m7a256m0a13warwhczsjhxa2" });
    expect(t.activity).toBe("looking_up");
    t = applyEvent(t, { ...typing(), id: "evt_01m7a256m0a13warwhczsjhxa3" });
    expect(t.activity).toBe("looking_up");
    t = applyEvent(t, completed());
    expect(t.activity).toBeUndefined();
    expect(startTurn(t).activity).toBeUndefined();
  });

  test("the footer says how long the person waited for the first words and for the whole reply", () => {
    let t = startTurn(userMessage(emptyTranscript(), "اياد"), 1_000);
    t = applyEvent(t, { ...typing("thinking"), id: "evt_01m7a256m0a13warwhczsjhxb1" }, 1_200);
    t = applyEvent(
      t,
      {
        ...envelope(undefined),
        id: "evt_01m7a256m0a13warwhczsjhxb2",
        type: "message.delta",
        data: { key: "turn_01m7a256m0a13warwhczsjhx9t:1:0", index: 0, text: "تشرفنا" },
      },
      2_100,
    );
    t = applyEvent(t, botText(2, "تشرفنا يا باشمهندس إياد"), 3_000);
    t = applyEvent(t, completed(), 3_400);
    expect(t.items.at(-1)).toMatchObject({ kind: "footer", waited: { firstMs: 1_100, totalMs: 2_400 } });
  });

  test("without the clock the footer keeps only the server's duration", () => {
    const t = run([botText(2, "أهلاً"), completed()]);
    const footer = t.items.at(-1);
    expect(footer).toMatchObject({ kind: "footer", durationMs: 1820 });
    expect(footer).not.toHaveProperty("waited");
  });
});

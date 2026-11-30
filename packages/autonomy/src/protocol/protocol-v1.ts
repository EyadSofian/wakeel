import type { AutonomousNode, BotMessagePayload } from "@wakeel/contracts";
import { issueKind } from "./outcome";
import {
  bodyText,
  classifyLine,
  endsWithQuestion,
  type Keyword,
  splitGlued,
  startsDirective,
  withoutGluedTail,
} from "./syntax";
import {
  type AutonomyProtocol,
  type FinishReason,
  PROTOCOL_MARK,
  type ProtocolContext,
  type ProtocolEvent,
  type ProtocolIssue,
  type ProtocolIssueCode,
  type ProtocolResult,
  type ResolvedExit,
  type ResponseReader,
} from "./types";
import { type Checked, checkExit, checkSay, checkSayHeader, type SayHeader } from "./validator";

type Block =
  /**
   * `sealed`: the body was the question written before a glued `:::choice` (ADR-069); text that
   * follows it is a new text message, not more of the question.
   */
  | { kind: "say"; line: number; header: SayHeader; body: string[]; sealed?: boolean }
  | { kind: "run"; line: number; body: string[] }
  | { kind: "exit"; line: number };

/** Message types whose body is text the user reads while it is written (ADR-062, ADR-066). */
const STREAMED_TYPES: ReadonlySet<SayHeader["type"]> = new Set<SayHeader["type"]>(["text", "choice"]);

/** Message types whose body is a question asked above their options. */
const QUESTION_TYPES: ReadonlySet<string> = new Set(["choice", "dropdown"]);

/**
 * Reads one reply in turn protocol v1 (architecture §6.2). Lines are handled as they complete; a
 * `:::say` is validated and emitted as soon as the next directive starts, so the user sees it while
 * the model is still writing. The first problem stops the reader: nothing after it is emitted, and
 * the reply neither runs code nor takes an exit.
 */
class V1Reader implements ResponseReader {
  private readonly ctx: ProtocolContext;
  /** The current, incomplete line. */
  private pending = "";
  private lineNo = 0;
  private block: Block | undefined;
  /** Lines before the first directive: blank, or the whole reply when it has no directives. */
  private readonly preamble: { line: number; text: string }[] = [];
  private seenDirective = false;
  private readonly messages: BotMessagePayload[] = [];
  private run: { code: string; line: number } | undefined;
  private exit: ResolvedExit | undefined;
  private issue: ProtocolIssue | undefined;
  private explicitEnd = false;
  private recovered = false;
  private closed = false;
  private events: ProtocolEvent[] = [];

  constructor(ctx: ProtocolContext) {
    this.ctx = ctx;
  }

  push(chunk: string): ProtocolEvent[] {
    if (this.closed) throw new Error("The reply reader has ended; create a new one for the next reply.");
    if (this.done()) return [];
    this.pending += chunk;
    let newline = this.pending.indexOf("\n");
    while (newline !== -1 && !this.done()) {
      const line = this.pending.slice(0, newline);
      this.pending = this.pending.slice(newline + 1);
      this.onLine(line);
      newline = this.pending.indexOf("\n");
    }
    if (this.done()) this.pending = "";
    else if (this.block?.kind === "say" && startsDirective(this.pending)) this.closeBlock();
    return this.take();
  }

  end(finishReason: FinishReason = "stop"): { events: ProtocolEvent[]; result: ProtocolResult } {
    if (this.closed) throw new Error("The reply reader has already ended.");
    this.closed = true;
    if (!this.done() && this.pending !== "") this.onLine(this.pending);
    this.pending = "";
    if (!this.issue) this.finish(finishReason);
    return { events: this.take(), result: this.result() };
  }

  partial(): { index: number; text: string } | undefined {
    if (this.closed || this.done()) return undefined;
    // A line that may still turn into a directive (":", ":::ru") is held back until it is known.
    // ADR-069: a directive glued to the end of the line is cut off with what may become one.
    const tail = withoutGluedTail(this.pending);
    const held = this.pending.startsWith(PROTOCOL_MARK) || PROTOCOL_MARK.startsWith(this.pending);
    const block = this.block;
    // ADR-063: in a conversational node, text before any directive is most likely an answer whose
    // `:::say text` line was left out; it streams as message 0. If `:::run` follows instead, the
    // reply is rejected and the client drops the partial text with the attempt.
    if (!this.seenDirective && !block && this.ctx.conversational) {
      const text = bodyText([...this.preamble.map((p) => p.text), ...(held ? [] : [tail])]);
      return text === "" ? undefined : { index: 0, text };
    }
    // ADR-066: a choice's question streams like text once its buttons line is complete; the buttons
    // themselves arrive with the validated `message.created`.
    if (block?.kind !== "say" || !STREAMED_TYPES.has(block.header.type)) return undefined;
    // A sealed question is complete; the line being written belongs to the next message.
    const shown = held || block.sealed ? block.body : [...block.body, tail];
    return { index: this.messages.length, text: bodyText(shown) };
  }

  private finish(finishReason: FinishReason): void {
    if (!this.explicitEnd && finishReason !== "stop") {
      this.reject("incomplete", "The reply was cut off before it finished. Write a shorter reply.");
      return;
    }
    if (!this.seenDirective) {
      this.recover();
      return;
    }
    this.closeBlock();
    if (this.issue) return;
    if (!this.run && !this.exit) {
      if (this.waitsForAnswer()) {
        // ADR-071: the reply ends by asking the user something, so it plainly waits for the answer.
        this.exit = { kind: "listen" };
        this.recovered = true;
        return;
      }
      this.reject(
        "no_action",
        "The reply sent messages but neither ran code nor took an exit. End every reply with :::run or :::exit.",
      );
    }
  }

  /**
   * ADR-071: a conversational reply that left out its exit but whose last message asks the user
   * something: buttons to pick from, or text that ends with a question mark. A reply that ends on a
   * statement ("let me check the price") most likely meant to run code next, so it stays `no_action`.
   */
  private waitsForAnswer(): boolean {
    const last = this.messages.at(-1);
    if (!this.ctx.conversational || !last) return false;
    if (QUESTION_TYPES.has(last.type)) return true;
    return last.type === "text" && endsWithQuestion(last.text);
  }

  /** Architecture §6.2 recovery: a reply with no directives. */
  private recover(): void {
    const text = bodyText(this.preamble.map((p) => p.text));
    if (text === "") {
      this.reject("empty_response", "The reply was empty. Reply with directives, for example :::say text.");
      return;
    }
    if (!this.ctx.conversational) {
      this.reject(
        "no_directives",
        "The reply had no directives. Write every reply as directives and leave through one of the exits.",
      );
      return;
    }
    const message = checkSay({ type: "text", props: {} }, text);
    const ok = this.accept(message, 1);
    if (!ok) return;
    this.messages.push(message.value);
    this.events.push({ type: "say", message: message.value, line: 1 });
    this.exit = { kind: "listen" };
    this.recovered = true;
  }

  private onLine(raw: string): void {
    this.lineNo++;
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    // Code is never split: ":::" in a string there is the program's business.
    const glued = this.block?.kind === "run" ? undefined : splitGlued(line);
    if (glued) {
      this.onGlued(glued.text, glued.directive);
      return;
    }
    const kind = classifyLine(line);
    switch (kind.kind) {
      case "directive":
        if (kind.recovered) this.recovered = true;
        this.onDirective(kind.keyword, kind.args);
        return;
      case "block_end":
        // ADR-071: a lone marker closes the say or run above it, like the end of a fenced block. It
        // adds nothing, so after an exit or before any directive it is skipped.
        this.recovered = true;
        if (this.block?.kind === "say" || this.block?.kind === "run") this.closeBlock();
        return;
      case "unknown_directive":
        this.reject(
          "unknown_directive",
          `"${[...line].slice(0, 40).join("")}" is not a directive. A line that starts with ${PROTOCOL_MARK} must be :::say, :::run, :::exit or :::end.`,
          this.lineNo,
        );
        return;
      case "misplaced_directive":
        this.reject(
          "directive_not_at_line_start",
          "A directive must start at the very beginning of its line, with nothing before the marker.",
          this.lineNo,
        );
        return;
      case "text":
        this.onText(line);
        return;
    }
  }

  /**
   * ADR-069: a directive written at the end of a line of text. The text is read as its own line, then
   * the directive; when the directive opens a choice or dropdown and the text is a question, the text
   * is that question ("Which one?:::choice {…}").
   */
  private onGlued(text: string, directiveLine: string): void {
    const kind = classifyLine(directiveLine);
    if (kind.kind !== "directive") return;
    this.recovered = true;
    const type = kind.args.split(/[\s{]/, 1)[0] ?? "";
    if (kind.keyword === "say" && QUESTION_TYPES.has(type) && endsWithQuestion(text)) {
      this.onDirective("say", kind.args);
      if (this.block?.kind === "say") {
        this.block.body.push(text);
        this.block.sealed = true;
      }
      return;
    }
    this.onText(text);
    if (!this.done()) this.onDirective(kind.keyword, kind.args);
  }

  private onText(line: string): void {
    const block = this.block;
    if (!block && !this.seenDirective) {
      this.preamble.push({ line: this.lineNo, text: line });
      return;
    }
    // ADR-069: what follows a glued question is a text message of its own. ADR-071: so is text after
    // a lone marker closed the block above it; after a run, the order rules then reject it.
    if (!block || (block.kind === "say" && block.sealed)) {
      if (line.trim() === "") return;
      this.onDirective("say", "text");
      if (this.block?.kind === "say") this.block.body.push(line);
      return;
    }
    if (block.kind !== "exit") {
      block.body.push(line);
      return;
    }
    if (line.trim() !== "") {
      this.reject(
        "exit_body",
        "Exit data goes on the same line as :::exit, as one JSON value. Only :::end may follow an exit.",
        this.lineNo,
      );
    }
  }

  private onDirective(keyword: Keyword, args: string): void {
    if (keyword === "end") {
      // `:::end` alone does not count as a directive for recovery: it is the stop sequence, so most
      // providers never show it, and a plain reply should not be treated differently when one does.
      if (this.seenDirective) this.closeBlock();
      this.explicitEnd = true;
      return;
    }
    if (!this.seenDirective) {
      const stray = this.preamble.find((p) => p.text.trim() !== "");
      // ADR-063: a whole answer followed by its exit, missing only the `:::say text` line, is read
      // as that say in a conversational node, like a reply with no directives at all (§6.2).
      // ADR-069: the same holds before a `:::say`; that text already streamed as message 0.
      if (stray && (keyword === "exit" || keyword === "say") && this.ctx.conversational) {
        this.seenDirective = true;
        const message = checkSay({ type: "text", props: {} }, bodyText(this.preamble.map((p) => p.text)));
        if (!this.accept(message, stray.line)) return;
        this.messages.push(message.value);
        this.events.push({ type: "say", message: message.value, line: stray.line });
        this.recovered = true;
      } else if (stray) {
        this.reject(
          "text_before_directive",
          "Text appeared before the first directive. Start the reply with a directive line such as :::say text.",
          stray.line,
        );
        return;
      }
      this.seenDirective = true;
    }
    this.closeBlock();
    if (this.done()) return;
    const line = this.lineNo;
    const misplaced = this.orderIssue(keyword, args);
    if (misplaced) {
      this.reject(misplaced[0], misplaced[1], line);
      return;
    }

    if (keyword === "say") {
      const header = checkSayHeader(this.ctx, args);
      if (this.accept(header, line)) this.block = { kind: "say", line, header: header.value, body: [] };
    } else if (keyword === "run") {
      this.block = { kind: "run", line, body: [] };
    } else {
      const exit = checkExit(this.ctx, args);
      if (!this.accept(exit, line)) return;
      this.exit = exit.value;
      this.block = { kind: "exit", line };
    }
  }

  /** The order rules: says, then at most one run, then at most one exit, then only `:::end`. */
  private orderIssue(keyword: Exclude<Keyword, "end">, args: string): [ProtocolIssueCode, string] | undefined {
    const afterExit = "Only :::end may follow :::exit.";
    switch (keyword) {
      case "say":
        if (this.exit) return ["say_after_exit", afterExit];
        if (this.run) return ["say_after_run", "Put every :::say before the :::run block."];
        return undefined;
      case "run":
        if (this.exit) return ["run_after_exit", afterExit];
        if (this.run) return ["run_twice", "A reply may contain only one :::run block."];
        if (args !== "")
          return ["run_arguments", ":::run takes nothing on its line. Put the code on the lines below it."];
        return undefined;
      case "exit":
        return this.exit ? ["exit_twice", "A reply may take only one exit."] : undefined;
    }
  }

  /** Ends the open block: emits a say, or keeps the run code. */
  private closeBlock(): void {
    const block = this.block;
    this.block = undefined;
    if (block?.kind === "say") {
      const message = checkSay(block.header, bodyText(block.body));
      if (!this.accept(message, block.line)) return;
      this.messages.push(message.value);
      this.events.push({ type: "say", message: message.value, line: block.line });
    } else if (block?.kind === "run") {
      const code = bodyText(block.body);
      // An empty run after something was said asks for nothing: drop it and keep the reply. Rejecting
      // it re-runs the model only to leave, after the say has already reached the user (ADR-063).
      if (code === "" && this.messages.length) this.recovered = true;
      else if (code === "") this.reject("run_empty", "The :::run block has no code.", block.line);
      else this.run = { code, line: block.line };
    }
  }

  private accept<T>(checked: Checked<T>, line: number): checked is { ok: true; value: T } {
    if (!checked.ok) this.reject(checked.code, checked.message, line);
    return checked.ok;
  }

  private reject(code: ProtocolIssueCode, message: string, line?: number): void {
    this.issue = { code, kind: issueKind(code), message, ...(line === undefined ? {} : { line }) };
    this.block = undefined;
    this.events.push({ type: "issue", issue: this.issue });
  }

  private done(): boolean {
    return this.issue !== undefined || this.explicitEnd;
  }

  private take(): ProtocolEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private result(): ProtocolResult {
    const base = { messages: [...this.messages], recovered: this.recovered, explicitEnd: this.explicitEnd };
    if (this.issue) return { ...base, issue: this.issue };
    return {
      ...base,
      ...(this.run ? { run: this.run } : {}),
      ...(this.exit ? { exit: this.exit } : {}),
    };
  }
}

/** Turn protocol v1: line directives `:::say`, `:::run`, `:::exit`, `:::end` (architecture §6.2). */
export const protocolV1: AutonomyProtocol = {
  id: "directives_v1",
  stopSequences: [`${PROTOCOL_MARK}end`],
  createReader: (ctx) => new V1Reader(ctx),
};

/** The protocol settings of an Autonomous Node. */
export function contextFromNode(node: AutonomousNode): ProtocolContext {
  return {
    conversational: node.conversational,
    allowHandoff: node.allowHandoff,
    exits: node.exits,
    messageTypes: node.messageTypes,
  };
}

import { LANGUAGE_FIXTURES, SCREENSHOT_FIXTURES } from "@wakeel/testing";
import type { FinishReason, ProtocolContext, ProtocolIssueCode, ResolvedExit } from "../../src/protocol/index";
import { ALL_TYPES, exitId, lines } from "./helpers";

/**
 * Turn protocol v1 cases (architecture §6.2, build plan 6.3). Each one is run whole, one code unit
 * at a time, at every two-chunk split and at seeded random splits; every chunking must give the
 * same events and the same result.
 */
export interface ParserCase {
  name: string;
  input: string;
  ctx?: Partial<ProtocolContext>;
  finish?: FinishReason;
  /** Message payloads sent, in order. Defaults to none. */
  says?: unknown[];
  run?: string;
  exit?: ResolvedExit;
  issue?: ProtocolIssueCode;
  issueLine?: number;
  recovered?: boolean;
}

const ar = (id: string): string => {
  const f = [...SCREENSHOT_FIXTURES, ...LANGUAGE_FIXTURES].find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f.text;
};

const text = (t: string, format: "markdown" | "plain" = "markdown") => ({ type: "text", text: t, format });
const LISTEN: ResolvedExit = { kind: "listen" };
const HANDOFF: Partial<ProtocolContext> = { allowHandoff: true };
const ALL: Partial<ProtocolContext> = { messageTypes: ALL_TYPES };

export const CASES: ParserCase[] = [
  /* ------------------------------------------------------------ valid shapes */
  {
    name: "spec example: two says then exit listen and end",
    input: lines(
      ":::say text",
      "Your order shipped yesterday and should arrive Thursday.",
      ':::say choice {"options":[{"label":"Track it","value":"track"},{"label":"That\'s all","value":"done"}]}',
      "Anything else?",
      ":::exit listen",
      ":::end",
    ),
    says: [
      text("Your order shipped yesterday and should arrive Thursday."),
      {
        type: "choice",
        text: "Anything else?",
        options: [
          { label: "Track it", value: "track" },
          { label: "That's all", value: "done" },
        ],
      },
    ],
    exit: LISTEN,
  },
  {
    name: "spec example: say then run and end",
    input: lines(
      ":::say text",
      "Let me check that order.",
      ":::run",
      'const order = await tables.orders.find({ where: { number: { eq: "5678" } }, limit: 1 })',
      "return order",
      ":::end",
    ),
    says: [text("Let me check that order.")],
    run: 'const order = await tables.orders.find({ where: { number: { eq: "5678" } }, limit: 1 })\nreturn order',
  },
  {
    name: "missing :::end after exit (the stop sequence was stripped)",
    input: lines(":::say text", "Hi", ":::exit listen"),
    says: [text("Hi")],
    exit: LISTEN,
  },
  {
    name: "missing :::end after a run block",
    input: lines(":::run", "return 1"),
    run: "return 1",
  },
  {
    name: "missing :::end with a trailing newline",
    input: ":::say text\nHi\n:::exit listen\n",
    says: [text("Hi")],
    exit: LISTEN,
  },
  { name: "exit only", input: lines(":::exit listen", ":::end"), exit: LISTEN },
  {
    name: "three says in order",
    input: lines(":::say text", "One", ":::say text", "Two", ":::say text", "Three", ":::exit listen"),
    says: [text("One"), text("Two"), text("Three")],
    exit: LISTEN,
  },
  {
    name: "text props set the format",
    input: lines(':::say text {"format":"plain"}', "*not bold*", ":::exit listen"),
    says: [text("*not bold*", "plain")],
    exit: LISTEN,
  },
  {
    name: "multi-line body keeps inner blank lines and drops outer ones",
    input: lines(":::say text", "", "Line one", "", "  - indented item", "Line three", "", "", ":::exit listen"),
    says: [text("Line one\n\n  - indented item\nLine three")],
    exit: LISTEN,
  },
  {
    name: "CRLF line endings",
    input: ":::say text\r\nHello\r\nWorld\r\n:::exit listen\r\n:::end\r\n",
    says: [text("Hello\nWorld")],
    exit: LISTEN,
  },
  {
    name: "trailing spaces after directive keywords",
    input: lines(":::say text   ", "Hi", ":::run  ", "return 2", ":::end   "),
    says: [text("Hi")],
    run: "return 2",
  },
  {
    name: "a tab separates the keyword from its arguments",
    input: lines(":::say\ttext", "Hi", ":::exit\tlisten"),
    says: [text("Hi")],
    exit: LISTEN,
  },
  {
    name: "blank lines before the first directive are fine",
    input: lines("", "   ", ":::say text", "Hi", ":::exit listen"),
    says: [text("Hi")],
    exit: LISTEN,
  },
  {
    name: "anything after :::end is ignored",
    input: lines(":::say text", "Hi", ":::exit listen", ":::end", ":::say text", "Ignored", "garbage"),
    says: [text("Hi")],
    exit: LISTEN,
  },
  {
    name: "run then exit are both kept for the precedence rule",
    input: lines(":::run", "workflow.status = 'checked'", ":::exit done", ":::end"),
    run: "workflow.status = 'checked'",
    exit: { kind: "exit", exitId: exitId("done"), name: "done", data: {} },
  },
  {
    name: "say, run and exit together",
    input: lines(":::say text", "Saving.", ":::run", "workflow.saved = true", ":::exit done"),
    says: [text("Saving.")],
    run: "workflow.saved = true",
    exit: { kind: "exit", exitId: exitId("done"), name: "done", data: {} },
  },

  /* ------------------------------------------------------------ message types */
  {
    name: "dropdown with a placeholder",
    ctx: ALL,
    input: lines(
      ':::say dropdown {"placeholder":"Pick a city","options":[{"label":"Cairo","value":"cai"}]}',
      "Where to?",
      ":::exit listen",
    ),
    says: [
      { type: "dropdown", text: "Where to?", placeholder: "Pick a city", options: [{ label: "Cairo", value: "cai" }] },
    ],
    exit: LISTEN,
  },
  {
    name: "image body becomes the caption",
    ctx: ALL,
    input: lines(
      ':::say image {"url":"https://cdn.example.com/a.png","alt":"Receipt"}',
      "Your receipt",
      ":::exit listen",
    ),
    says: [{ type: "image", url: "https://cdn.example.com/a.png", alt: "Receipt", caption: "Your receipt" }],
    exit: LISTEN,
  },
  {
    name: "image without a body has no caption",
    ctx: ALL,
    input: lines(':::say image {"url":"https://cdn.example.com/a.png"}', ":::exit listen"),
    says: [{ type: "image", url: "https://cdn.example.com/a.png" }],
    exit: LISTEN,
  },
  {
    name: "card takes everything from props",
    ctx: ALL,
    input: lines(
      ':::say card {"title":"Order 5678","actions":[{"type":"postback","label":"Track","value":"track"}]}',
      ":::exit listen",
    ),
    says: [{ type: "card", title: "Order 5678", actions: [{ type: "postback", label: "Track", value: "track" }] }],
    exit: LISTEN,
  },
  {
    name: "carousel",
    ctx: ALL,
    input: lines(':::say carousel {"items":[{"title":"A"},{"title":"B"}]}', ":::exit listen"),
    says: [
      {
        type: "carousel",
        items: [
          { title: "A", actions: [] },
          { title: "B", actions: [] },
        ],
      },
    ],
    exit: LISTEN,
  },
  {
    name: "location",
    ctx: ALL,
    input: lines(':::say location {"latitude":30.04,"longitude":31.23,"title":"Branch"}', ":::exit listen"),
    says: [{ type: "location", latitude: 30.04, longitude: 31.23, title: "Branch" }],
    exit: LISTEN,
  },
  {
    name: "file",
    ctx: ALL,
    input: lines(':::say file {"url":"https://cdn.example.com/i.pdf","name":"invoice.pdf"}', ":::exit listen"),
    says: [{ type: "file", url: "https://cdn.example.com/i.pdf", name: "invoice.pdf" }],
    exit: LISTEN,
  },

  /* ------------------------------------------------------------ bodies with :::-like text */
  {
    name: "body with ::: in the middle of a line",
    input: lines(":::say text", "Use ::: to separate sections.", ":::exit listen"),
    says: [text("Use ::: to separate sections.")],
    exit: LISTEN,
  },
  {
    name: "body line ending in :::",
    input: lines(":::say text", "Ratio 1:::2 and then :::", ":::exit listen"),
    says: [text("Ratio 1:::2 and then :::")],
    exit: LISTEN,
  },
  {
    name: "a marker followed by something that is not a directive stays text",
    input: lines(":::say text", "x:::ending", "ratio 1:::2", "y ::: exit", ":::exit listen"),
    says: [text("x:::ending\nratio 1:::2\ny ::: exit")],
    exit: LISTEN,
  },
  {
    name: "body with two colons is text",
    input: lines(":::say text", "::say text", ":: :end", ":::exit listen"),
    says: [text("::say text\n:: :end")],
    exit: LISTEN,
  },
  {
    name: "body with full-width colons is text",
    input: lines(":::say text", "：：：say text", ":::exit listen"),
    says: [text("：：：say text")],
    exit: LISTEN,
  },
  {
    name: "body with a word that starts like a directive is still a column-0 marker",
    input: lines(":::say text", "Hi", ":::sayonara", ":::exit listen"),
    says: [],
    issue: "unknown_directive",
    issueLine: 3,
  },
  {
    // ADR-071: before, this was `unknown_directive`.
    name: "body line that is only the marker ends the say",
    input: lines(":::say text", "Hi", ":::", ":::exit listen"),
    says: [text("Hi")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "indented directive inside a body",
    input: lines(":::say text", "Hi", "  :::exit listen"),
    issue: "directive_not_at_line_start",
    issueLine: 3,
  },
  {
    name: "directive behind a right-to-left mark",
    input: lines(":::say text", "مرحبا", "‏:::exit listen"),
    issue: "directive_not_at_line_start",
    issueLine: 3,
  },
  {
    name: "props JSON containing :::end",
    input: lines(':::say choice {"options":[{"label":"Say :::end","value":":::end"}]}', "Pick", ":::exit listen"),
    says: [{ type: "choice", text: "Pick", options: [{ label: "Say :::end", value: ":::end" }] }],
    exit: LISTEN,
  },
  {
    name: "exit data containing :::",
    input: lines(':::exit order_found {"orderId":"A:::B","note":":::run"}'),
    exit: {
      kind: "exit",
      exitId: exitId("orderFound"),
      name: "order_found",
      data: { orderId: "A:::B", note: ":::run" },
    },
  },
  {
    name: "run body with ::: inside strings and ternaries",
    input: lines(":::run", "const s = `a ::: b`", "const t = ok ? 1 : 2", "return { s, t }", ":::end"),
    run: "const s = `a ::: b`\nconst t = ok ? 1 : 2\nreturn { s, t }",
  },

  /* ------------------------------------------------------------ Arabic */
  {
    name: "pure Arabic body",
    input: lines(":::say text", ar("pure_arabic"), ":::exit listen"),
    says: [text(ar("pure_arabic"))],
    exit: LISTEN,
  },
  {
    name: "Egyptian dialect, two lines",
    input: lines(":::say text", ar("egyptian"), ar("arabic_product_code"), ":::exit listen"),
    says: [text(`${ar("egyptian")}\n${ar("arabic_product_code")}`)],
    exit: LISTEN,
  },
  {
    name: "Arabic–English code-switching body",
    input: lines(":::say text", ar("code_switch"), ":::exit listen"),
    says: [text(ar("code_switch"))],
    exit: LISTEN,
  },
  {
    name: "Arabic with diacritics and emoji",
    input: lines(":::say text", ar("arabic_diacritics"), ar("emoji"), ":::exit listen"),
    says: [text(`${ar("arabic_diacritics")}\n${ar("emoji")}`)],
    exit: LISTEN,
  },
  {
    name: "Arabic-Indic digits and a URL",
    input: lines(":::say text", ar("arabic_indic_digits"), ar("arabic_url"), ":::exit listen"),
    says: [text(`${ar("arabic_indic_digits")}\n${ar("arabic_url")}`)],
    exit: LISTEN,
  },
  {
    name: "Arabic choice labels",
    input: lines(
      ':::say choice {"options":[{"label":"تتبع الطلب","value":"track"},{"label":"خلاص كده","value":"done"}]}',
      "تحب أعمل إيه؟",
      ":::exit listen",
    ),
    says: [
      {
        type: "choice",
        text: "تحب أعمل إيه؟",
        options: [
          { label: "تتبع الطلب", value: "track" },
          { label: "خلاص كده", value: "done" },
        ],
      },
    ],
    exit: LISTEN,
  },
  {
    name: "Arabic exit data",
    input: lines(':::exit order_found {"orderId":"٤٥١٢٣","note":"العميل مستعجل"}'),
    exit: {
      kind: "exit",
      exitId: exitId("orderFound"),
      name: "order_found",
      data: { orderId: "٤٥١٢٣", note: "العميل مستعجل" },
    },
  },
  {
    name: "Arabic body with an RTL mark inside a line is text",
    input: lines(":::say text", "‏رقم الطلب: ORD-1", ":::exit listen"),
    says: [text("‏رقم الطلب: ORD-1")],
    exit: LISTEN,
  },
  {
    name: "plain Arabic reply is recovered when conversational",
    input: ar("gulf"),
    says: [text(ar("gulf"))],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "run body with Arabic strings",
    input: lines(":::run", `workflow.reply = "${ar("egyptian")}"`, ":::exit done"),
    run: `workflow.reply = "${ar("egyptian")}"`,
    exit: { kind: "exit", exitId: exitId("done"), name: "done", data: {} },
  },

  /* ------------------------------------------------------------ recovery and incomplete replies */
  {
    name: "plain text is recovered as say text + exit listen",
    input: lines("Your order shipped.", "It arrives Thursday."),
    says: [text("Your order shipped.\nIt arrives Thursday.")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "plain text then :::end is still recovered",
    input: lines("Your order shipped.", ":::end"),
    says: [text("Your order shipped.")],
    exit: LISTEN,
    recovered: true,
  },
  {
    // ADR-063: the most common rejection in the Engosoft pilot (35 of 125 iterations): a whole answer
    // with its exit, missing only the `:::say text` line above it.
    name: "an answer without its :::say line before an exit is recovered when conversational",
    input: lines(
      "**أعلى بوست تفاعلاً:** شهادة CFM",
      "",
      "| البوست | التفاعلات |",
      "|---|---:|",
      "| CFM | 1,615 |",
      ":::exit listen",
      ":::end",
    ),
    says: [text("**أعلى بوست تفاعلاً:** شهادة CFM\n\n| البوست | التفاعلات |\n|---|---:|\n| CFM | 1,615 |")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "an answer without its :::say line before a named exit is recovered",
    input: lines("Your order 5678 is on its way.", ':::exit order_found {"orderId": "5678"}'),
    says: [text("Your order 5678 is on its way.")],
    exit: { kind: "exit", exitId: exitId("orderFound"), name: "order_found", data: { orderId: "5678" } },
    recovered: true,
  },
  {
    name: "text before an exit is still a protocol error when not conversational",
    ctx: { conversational: false },
    input: lines("Done.", ":::exit done"),
    issue: "text_before_directive",
    issueLine: 1,
  },
  {
    name: "text before a run is still a protocol error",
    input: lines("Let me look that up.", ":::run", "return 1"),
    issue: "text_before_directive",
    issueLine: 1,
  },
  {
    name: "plain text is a protocol error when not conversational",
    ctx: { conversational: false },
    input: "Your order shipped.",
    issue: "no_directives",
  },
  { name: "empty reply", input: "", issue: "empty_response" },
  { name: "whitespace-only reply", input: "  \n\n\t\n", issue: "empty_response" },
  { name: "only :::end", input: ":::end", issue: "empty_response" },
  {
    name: "plain text with an indented directive is not recovered",
    input: lines("Sure thing.", "  :::exit listen"),
    issue: "directive_not_at_line_start",
    issueLine: 2,
  },
  {
    name: "plain text cut off by the length limit is not recovered",
    input: "Your order shipped and",
    finish: "length",
    issue: "incomplete",
  },
  {
    name: "cut off inside a say keeps the says already finished",
    input: lines(":::say text", "First.", ":::say text", "Second and"),
    finish: "length",
    says: [text("First.")],
    issue: "incomplete",
  },
  {
    name: "length finish after an explicit :::end is complete",
    input: lines(":::say text", "Hi", ":::exit listen", ":::end"),
    finish: "length",
    says: [text("Hi")],
    exit: LISTEN,
  },
  {
    name: "stream error before :::end",
    input: lines(":::run", "return 1"),
    finish: "error",
    issue: "incomplete",
  },
  {
    name: "says without a run or an exit",
    input: lines(":::say text", "Hi", ":::end"),
    says: [text("Hi")],
    issue: "no_action",
  },

  /* ------------------------------------------------------------ order rules */
  {
    name: "two run blocks",
    input: lines(":::say text", "Checking.", ":::run", "return 1", ":::run", "return 2", ":::end"),
    says: [text("Checking.")],
    issue: "run_twice",
    issueLine: 5,
  },
  {
    name: "say after run",
    input: lines(":::run", "return 1", ":::say text", "Late", ":::end"),
    issue: "say_after_run",
    issueLine: 3,
  },
  {
    name: "say after exit",
    input: lines(":::exit listen", ":::say text", "Late"),
    issue: "say_after_exit",
    issueLine: 2,
  },
  {
    name: "run after exit",
    input: lines(":::exit done", ":::run", "return 1"),
    issue: "run_after_exit",
    issueLine: 2,
  },
  {
    name: "two exits",
    input: lines(":::exit done", ":::exit listen"),
    issue: "exit_twice",
    issueLine: 2,
  },
  {
    name: "text before the first say is its own message in a conversational node (ADR-069)",
    input: lines("Sure!", ":::say text", "Hi", ":::exit listen"),
    says: [text("Sure!"), text("Hi")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "text before the first say is still a protocol error when not conversational",
    ctx: { conversational: false },
    input: lines("Sure!", ":::say text", "Hi", ":::exit done"),
    issue: "text_before_directive",
    issueLine: 1,
  },

  /* ------------------------------------------------------------ glued directives (ADR-069) */
  {
    name: "production: a question with its choice and exit glued to the ends of its lines",
    input: lines(
      'ولا يهمك، يا باشمهندس. تحب أعرّفك على الخيارات، أم جئت تبحث عن شيء معيّن؟:::choice {"options":[{"label":"أعرّفني بالخيارات","value":"explore"},{"label":"أبحث عن دورة","value":"course"}]}',
      "ما اسمك الكريم؟:::exit listen",
      ":::end",
    ),
    says: [
      {
        type: "choice",
        text: "ولا يهمك، يا باشمهندس. تحب أعرّفك على الخيارات، أم جئت تبحث عن شيء معيّن؟",
        options: [
          { label: "أعرّفني بالخيارات", value: "explore" },
          { label: "أبحث عن دورة", value: "course" },
        ],
      },
      text("ما اسمك الكريم؟"),
    ],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "production: a question with its choice glued, and the exit on its own line",
    input: lines(
      'هل تبحث عن دورة في مجال معيّن؟:::choice {"options":[{"label":"نعم، أبحث","value":"yes"},{"label":"لا، فقط أستفسر","value":"no"}]}',
      ":::exit listen",
    ),
    says: [
      {
        type: "choice",
        text: "هل تبحث عن دورة في مجال معيّن؟",
        options: [
          { label: "نعم، أبحث", value: "yes" },
          { label: "لا، فقط أستفسر", value: "no" },
        ],
      },
    ],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "production: an answer with its exit glued to the last sentence",
    input: "لا، الدورة المسجّلة متاحة لمدة سنة من تاريخ التفعيل.:::exit listen",
    says: [text("لا، الدورة المسجّلة متاحة لمدة سنة من تاريخ التفعيل.")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a glued choice after a statement keeps the statement as text and asks the next lines",
    input: lines(
      'Here are the tracks.:::say choice {"options":[{"label":"Revit","value":"revit"}]}',
      "Which one suits you?",
      ":::exit listen",
    ),
    says: [
      text("Here are the tracks."),
      { type: "choice", text: "Which one suits you?", options: [{ label: "Revit", value: "revit" }] },
    ],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a glued question with nothing after its buttons line",
    input: lines('Which one?:::say choice {"options":[{"label":"A","value":"a"}]}', ":::exit listen"),
    says: [{ type: "choice", text: "Which one?", options: [{ label: "A", value: "a" }] }],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "blank lines after a glued question are not a message",
    input: lines('Which one?:::choice{"options":[{"label":"A","value":"a"}]}', "", "  ", ":::exit listen"),
    says: [{ type: "choice", text: "Which one?", options: [{ label: "A", value: "a" }] }],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a glued say text inside a say body starts the next message",
    input: lines(":::say text", "First.:::say text", "Second.", ":::exit listen"),
    says: [text("First."), text("Second.")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a glued run after a say",
    input: lines(":::say text", "Let me check.:::run", "return 1"),
    says: [text("Let me check.")],
    run: "return 1",
    recovered: true,
  },
  {
    name: "code is never split at a marker",
    input: lines(":::run", 'const s = "a:::exit listen";', "return s"),
    run: 'const s = "a:::exit listen";\nreturn s',
  },
  {
    name: "a glued exit in a non-conversational node is still text before a directive",
    ctx: { conversational: false },
    input: "Done.:::exit done",
    issue: "text_before_directive",
    issueLine: 1,
    recovered: true,
  },
  {
    name: "a glued choice of a type the node does not allow is reported",
    input: lines('Which city?:::dropdown {"options":[{"label":"Cairo","value":"cairo"}]}', ":::exit listen"),
    issue: "say_type_not_allowed",
    issueLine: 1,
    recovered: true,
  },
  {
    name: "text glued to :::end after an exit is still exit body",
    input: lines(":::say text", "Bye.", ":::exit done", "", "x:::end"),
    says: [text("Bye.")],
    issue: "exit_body",
    recovered: true,
  },

  /* ------------------------------------------------------------ say shorthand (ADR-069) */
  {
    name: "a message type written as the directive is read as its say",
    input: lines(':::choice {"options":[{"label":"Yes","value":"y"}]}', "Shall we start?", ":::exit listen"),
    says: [{ type: "choice", text: "Shall we start?", options: [{ label: "Yes", value: "y" }] }],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a text shorthand with no properties",
    input: lines(":::text", "مرحبا Majed", ":::exit listen"),
    says: [text("مرحبا Majed")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a shorthand of a type the node does not allow is reported",
    input: lines(':::image {"url":"https://example.com/a.png"}', ":::exit listen"),
    issue: "say_type_not_allowed",
    issueLine: 1,
    recovered: true,
  },

  /* ------------------------------------------------------------ lone marker (ADR-071) */
  {
    name: "production: a lone ::: closes a say and the choice after it is read (fast model, 2026-11-30)",
    input: lines(
      ":::say text",
      "بالطبع. شهادة **CFM** موجهة لمتخصصي إدارة المرافق، وتساعدك على الاستعداد لاختبار **Certified Facility Manager**. هل تعمل أو تستهدف مجال إدارة المرافق؟",
      ":::",
      ':::say choice {"options":[{"label":"نعم، إدارة مرافق","value":"facilities"},{"label":"مجال آخر","value":"other"},{"label":"أريد تفاصيل الدورة","value":"details"}]}',
      "اختر ما يناسبك، وسأوجّهك للتفاصيل الأنسب.",
      ":::exit listen",
      ":::end",
    ),
    says: [
      text(
        "بالطبع. شهادة **CFM** موجهة لمتخصصي إدارة المرافق، وتساعدك على الاستعداد لاختبار **Certified Facility Manager**. هل تعمل أو تستهدف مجال إدارة المرافق؟",
      ),
      {
        type: "choice",
        text: "اختر ما يناسبك، وسأوجّهك للتفاصيل الأنسب.",
        options: [
          { label: "نعم، إدارة مرافق", value: "facilities" },
          { label: "مجال آخر", value: "other" },
          { label: "أريد تفاصيل الدورة", value: "details" },
        ],
      },
    ],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a lone ::: with trailing spaces closes the say",
    input: lines(":::say text", "Hi", "::: \t", ":::exit listen"),
    says: [text("Hi")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a lone ::: closes a run block",
    input: lines(":::say text", "One", ":::run", "return 1", ":::", ":::end"),
    says: [text("One")],
    run: "return 1",
    recovered: true,
  },
  {
    name: "text after a lone ::: is a text message of its own",
    input: lines(":::say text", "أهلاً يا باشمهندس", ":::", "", "ما اسمك الكريم؟", ":::exit listen"),
    says: [text("أهلاً يا باشمهندس"), text("ما اسمك الكريم؟")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a lone ::: after each say, as a closing fence",
    input: lines(":::say text", "One", ":::", ":::say text", "Two", ":::", ":::exit listen", ":::end"),
    says: [text("One"), text("Two")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a lone ::: after an exit is ignored",
    input: lines(":::say text", "Hi", ":::exit listen", ":::", ":::end"),
    says: [text("Hi")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "text after an exit closed by a lone ::: is still exit body",
    input: lines(":::say text", "Hi", ":::exit listen", ":::", "Bye"),
    says: [text("Hi")],
    issue: "exit_body",
    issueLine: 5,
    recovered: true,
  },
  {
    name: "text after a lone ::: that closed a run is a say after the run",
    input: lines(":::run", "return 1", ":::", "Done"),
    issue: "say_after_run",
    issueLine: 4,
    recovered: true,
  },
  {
    name: "a lone ::: before any directive is ignored",
    input: lines("Hello", ":::", ":::exit listen"),
    says: [text("Hello")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a lone ::: before any directive in a non-conversational node is ignored",
    ctx: { conversational: false },
    input: lines(":::", ":::exit done"),
    exit: { kind: "exit", exitId: exitId("done"), name: "done", data: {} },
    recovered: true,
  },
  { name: "lone markers only", input: lines(":::", ":::"), issue: "empty_response", recovered: true },
  {
    name: "a lone ::: inside code is never part of the code",
    input: lines(":::run", "const a = 1", ":::", "return a"),
    issue: "say_after_run",
    issueLine: 4,
    recovered: true,
  },

  /* ------------------------------------------------------------ punctuated :::end (ADR-071) */
  {
    name: "production: :::end with a full stop after a run",
    input: lines(":::run", 'return await tools.searchKnowledge("Revit MEP نمذجة أنظمة HVAC المحاضرة");', ":::end."),
    run: 'return await tools.searchKnowledge("Revit MEP نمذجة أنظمة HVAC المحاضرة");',
    recovered: true,
  },
  {
    name: "production: :::end with a full stop and stray words after an exit",
    input: lines(":::say text", "متاح التقسيط حتى 4 دفعات.", ":::exit listen", ":::end. مفتاح? "),
    says: [text("متاح التقسيط حتى 4 دفعات.")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: ":::end with other punctuation",
    input: lines(":::say text", "Hi", ":::exit listen", ":::end!"),
    says: [text("Hi")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a word that starts with end is not :::end",
    input: lines(":::say text", "Hi", ":::endless", ":::exit listen"),
    issue: "unknown_directive",
    issueLine: 3,
  },
  {
    name: "an Arabic letter after :::end is not :::end",
    input: lines(":::say text", "Hi", ":::endم", ":::exit listen"),
    issue: "unknown_directive",
    issueLine: 3,
  },
  {
    name: "punctuation after other keywords is still an unknown directive",
    input: lines(":::say text", "Hi", ":::exit. listen"),
    issue: "unknown_directive",
    issueLine: 3,
  },

  /* ------------------------------------------------------------ a reply that ends on a question (ADR-071) */
  {
    name: "production: an answer and a shorthand choice with no exit wait for the user (fast model, 2026-11-30)",
    input: lines(
      "لدينا دورات BIM معمارية وإنشائية وMEP، تشمل أساسيات التخصص، Revit والتنسيق باستخدام Navisworks. ما اسمك الكريم لأرشّح لك الأنسب؟🌟",
      ':::choice {"options":[{"label":"معماري","value":"architectural"},{"label":"إنشائي","value":"structural"},{"label":"MEP","value":"mep"},{"label":"أخرى","value":"other"}]}',
      "أي مجال BIM يهمك أكثر؟",
    ),
    says: [
      text(
        "لدينا دورات BIM معمارية وإنشائية وMEP، تشمل أساسيات التخصص، Revit والتنسيق باستخدام Navisworks. ما اسمك الكريم لأرشّح لك الأنسب؟🌟",
      ),
      {
        type: "choice",
        text: "أي مجال BIM يهمك أكثر؟",
        options: [
          { label: "معماري", value: "architectural" },
          { label: "إنشائي", value: "structural" },
          { label: "MEP", value: "mep" },
          { label: "أخرى", value: "other" },
        ],
      },
    ],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a choice with no exit waits for the user",
    input: lines(':::say choice {"options":[{"label":"Yes","value":"y"}]}', "Shall we start"),
    says: [{ type: "choice", text: "Shall we start", options: [{ label: "Yes", value: "y" }] }],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a dropdown with no exit and an explicit :::end waits for the user",
    ctx: ALL,
    input: lines(':::say dropdown {"options":[{"label":"القاهرة","value":"cairo"}]}', "اختر مدينتك", ":::end"),
    says: [{ type: "dropdown", text: "اختر مدينتك", options: [{ label: "القاهرة", value: "cairo" }] }],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "an Arabic question with no exit waits for the user",
    input: lines(":::say text", "تشرفنا يا باشمهندس. في أي مجال تعمل أو تدرس؟"),
    says: [text("تشرفنا يا باشمهندس. في أي مجال تعمل أو تدرس؟")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "an Arabic question ending in an emoji with no exit waits for the user",
    input: lines(":::say text", "ما اسمك الكريم لأرشّح لك الأنسب؟🌟"),
    says: [text("ما اسمك الكريم لأرشّح لك الأنسب؟🌟")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a question in bold with no exit waits for the user",
    input: lines(":::say text", "What is your **name?**", ":::end"),
    says: [text("What is your **name?**")],
    exit: LISTEN,
    recovered: true,
  },
  {
    name: "a statement with no exit still needs an action",
    input: lines(":::say text", "دقيقة أتحقق لك من السعر."),
    says: [text("دقيقة أتحقق لك من السعر.")],
    issue: "no_action",
  },
  {
    name: "a question followed by a statement with no exit still needs an action",
    input: lines(":::say text", "Which course?", ":::say text", "Let me check the dates."),
    says: [text("Which course?"), text("Let me check the dates.")],
    issue: "no_action",
  },
  {
    name: "a question with no exit in a non-conversational node still needs an action",
    ctx: { conversational: false },
    input: lines(":::say text", "Which course?"),
    says: [text("Which course?")],
    issue: "no_action",
  },
  {
    name: "a question with no exit cut off by the length limit is incomplete",
    input: lines(":::say text", "Which course?"),
    finish: "length",
    issue: "incomplete",
  },
  {
    name: "parsing stops at the first error",
    input: lines(":::say text", "One", ":::say text", "Two", ":::ask", ":::say text", "Three", ":::exit listen"),
    // "Two" was still open when the bad line arrived, so it is not sent.
    says: [text("One")],
    issue: "unknown_directive",
    issueLine: 5,
  },
  { name: "four colons", input: lines("::::say text", "Hi"), issue: "unknown_directive", issueLine: 1 },
  { name: "upper-case keyword", input: lines(":::SAY text", "Hi"), issue: "unknown_directive", issueLine: 1 },

  /* ------------------------------------------------------------ say errors */
  { name: "say without a type", input: lines(":::say", "Hi", ":::exit listen"), issue: "say_type_missing" },
  { name: "unknown message type", input: lines(":::say video", "Hi", ":::exit listen"), issue: "say_type_unknown" },
  {
    name: "message type the node does not allow",
    input: lines(':::say card {"title":"A"}', ":::exit listen"),
    issue: "say_type_not_allowed",
  },
  {
    name: "custom messages are never allowed",
    ctx: ALL,
    input: lines(':::say custom {"name":"x","data":1}', ":::exit listen"),
    issue: "say_type_not_allowed",
  },
  { name: "props that are not JSON", input: lines(":::say text {format: plain}", "Hi"), issue: "say_props_invalid" },
  { name: "props that are a JSON array", input: lines(':::say text ["plain"]', "Hi"), issue: "say_props_invalid" },
  {
    name: "props that repeat the type",
    input: lines(':::say text {"type":"choice"}', "Hi", ":::exit listen"),
    issue: "say_props_invalid",
  },
  {
    name: "props that carry the body text",
    input: lines(':::say text {"text":"Hi"}', ":::exit listen"),
    issue: "say_props_invalid",
  },
  { name: "text with an empty body", input: lines(":::say text", "   ", ":::exit listen"), issue: "say_body_missing" },
  {
    name: "choice with an empty body",
    input: lines(':::say choice {"options":[{"label":"A","value":"a"}]}', ":::exit listen"),
    issue: "say_body_missing",
  },
  {
    name: "card with a body",
    ctx: ALL,
    input: lines(':::say card {"title":"A"}', "Some text", ":::exit listen"),
    issue: "say_body_not_allowed",
  },
  { name: "choice without options", input: lines(":::say choice", "Pick", ":::exit listen"), issue: "say_invalid" },
  {
    name: "unknown prop key",
    input: lines(':::say text {"colour":"red"}', "Hi", ":::exit listen"),
    issue: "say_invalid",
  },
  {
    name: "text longer than the message limit",
    input: lines(":::say text", "ا".repeat(8_001), ":::exit listen"),
    issue: "say_invalid",
  },

  /* ------------------------------------------------------------ run errors */
  { name: "run with arguments", input: lines(":::run js", "return 1"), issue: "run_arguments", issueLine: 1 },
  { name: "empty run block", input: lines(":::run", "", "  ", ":::end"), issue: "run_empty" },
  {
    // ADR-068 trace: the fast model greeted, then wrote an empty `:::run` before its exit. The
    // greeting had already streamed; rejecting it cost a second model call only to leave.
    name: "an empty run block after a say is dropped and the exit kept",
    input: lines(":::say text", "أهلاً وسهلاً", ":::run", ":::exit listen", ":::end"),
    says: [text("أهلاً وسهلاً")],
    exit: LISTEN,
    recovered: true,
  },

  /* ------------------------------------------------------------ exit errors */
  { name: "exit without a name", input: ":::exit", issue: "exit_name_missing" },
  { name: "unknown exit", input: ":::exit finished", issue: "exit_unknown" },
  {
    name: "listen when the node is not conversational",
    ctx: { conversational: false },
    input: ":::exit listen",
    issue: "exit_unknown",
  },
  { name: "handoff when the node does not allow it", input: ":::exit handoff", issue: "exit_unknown" },
  {
    name: "handoff with a reason and summary",
    ctx: HANDOFF,
    input: ':::exit handoff {"reason":"Refund over limit","summary":"طلب استرجاع ٢٥٠ جنيه"}',
    exit: { kind: "handoff", reason: "Refund over limit", summary: "طلب استرجاع ٢٥٠ جنيه" },
  },
  { name: "handoff without data", ctx: HANDOFF, input: ":::exit handoff", exit: { kind: "handoff" } },
  {
    name: "handoff with an unknown field",
    ctx: HANDOFF,
    input: ':::exit handoff {"priority":"high"}',
    issue: "exit_data_invalid",
  },
  { name: "exit data that is not JSON", input: ":::exit order_found {orderId: 1}", issue: "exit_data_invalid" },
  {
    name: "exit data that does not match the schema",
    input: ':::exit order_found {"orderId":42}',
    issue: "exit_data_mismatch",
  },
  { name: "exit with a schema and no data", input: ":::exit order_found", issue: "exit_data_mismatch" },
  { name: "exit without a schema given data", input: ':::exit done {"a":1}', issue: "exit_data_invalid" },
  { name: "listen given data", input: ':::exit listen {"a":1}', issue: "exit_data_invalid" },
  {
    name: "JSON on the line after the exit",
    input: lines(":::exit done", '{"reason":"finished"}', ":::end"),
    issue: "exit_body",
    issueLine: 2,
  },
];

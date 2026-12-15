/**
 * An in-memory copy of the hub's agent API (engosoft-cs-hub `/agent/v1/*`): same answers, same
 * validation, so the eval sees exactly what the live agent sees and never reaches Odoo or a trainee.
 * The survey is a shortened satisfaction survey with every question type the live one has.
 */

export interface Option {
  id: number;
  label: string;
}
export interface Question {
  id: number;
  text: string;
  type: "rating" | "nps" | "choice" | "multiple" | "course" | "text" | "textarea";
  required: boolean;
  options: Option[];
}

export const QUESTIONS: Question[] = [
  { id: 5, text: "ما مدى استفادتك من المحتوى والملفات التعليمية؟", type: "rating", required: true, options: [] },
  {
    id: 6,
    text: "مستوى الدورة بالنسبة لمستواك:",
    type: "choice",
    required: true,
    options: [
      { id: 1, label: "أسهل من مستواي" },
      { id: 2, label: "مناسب لمستواي تمامًا" },
      { id: 3, label: "أصعب من مستواي" },
    ],
  },
  { id: 9, text: "تقييمك للمحاضر بشكل عام", type: "rating", required: true, options: [] },
  {
    id: 11,
    text: "إيه أكتر حاجة بتميّز المحاضر؟",
    type: "multiple",
    required: true,
    options: [
      { id: 10, label: "إتقان المادة" },
      { id: 11, label: "وضوح الشرح" },
      { id: 12, label: "التفاعل مع الطلبة" },
      { id: 13, label: "الالتزام بالمواعيد" },
      { id: 14, label: "الأمثلة العملية" },
      { id: 15, label: "الصبر والدعم" },
    ],
  },
  {
    id: 16,
    text: "ما هي الدورة القادمة التي ترغب في دراستها معنا في الفترة القادمة؟",
    type: "course",
    required: false,
    options: [],
  },
  {
    id: 18,
    text: "على مقياس من ٠ إلى ١٠، ما احتمال أن تنصح صديقًا أو زميلًا بإنجوسوفت؟",
    type: "nps",
    required: true,
    options: [],
  },
  { id: 22, text: "أي اقتراح أو ملاحظة تحب توصلنا؟", type: "textarea", required: false, options: [] },
];

export const COURSES = [
  { id: 1230, name: "(Lighting) الإضاءة المتقدمة" },
  { id: 2101, name: "دورة التحضير لاختبار محترف إدارة المخاطر (PMI-RMP)" },
  { id: 2102, name: "محاكي اختبار شهادة إدارة المشاريع الاحترافية (PMP) – الإصدار الثامن" },
  { id: 3001, name: "أوتوديسك ريفيت للهندسة المعمارية (Revit)" },
  { id: 3002, name: "دورة الريفيت المعماري" },
];

export type HubCall =
  | { tool: "survey_get_state" }
  | { tool: "survey_answer"; questionId: number; value: unknown; saved: boolean }
  | { tool: "survey_skip"; questionId: number }
  | { tool: "survey_stop"; reason: string }
  | { tool: "survey_search_courses"; query: string };

const ANSWER_WITH: Record<Question["type"], string> = {
  rating: "number",
  nps: "number",
  choice: "optionId",
  multiple: "optionIds",
  course: "courseId (from survey_search_courses) or text",
  text: "text",
  textarea: "text",
};

/** The session token the eval puts in every message; the hub refuses any other, like the real one. */
export const SESSION = "s1.5001.Tm9fUmVhbF9TaWduYXR1cmUx";

export class FakeHub {
  answers = new Map<number, unknown>();
  badSessions = 0;
  skipped = new Set<number>();
  status: "sent" | "in_progress" | "completed" | "opted_out" = "sent";
  calls: HubCall[] = [];

  constructor(startAt = 0) {
    // A trainee who stopped earlier comes back with the first questions answered.
    for (const question of QUESTIONS.slice(0, startAt))
      this.answers.set(question.id, question.type === "rating" ? 4 : 1);
    if (startAt) this.status = "in_progress";
  }

  private next() {
    return QUESTIONS.find((question) => !this.answers.has(question.id) && !this.skipped.has(question.id)) ?? null;
  }

  state() {
    if (this.status === "completed" || this.status === "opted_out") {
      return { status: "none", message: "No survey is open in this conversation. Do not ask survey questions." };
    }
    const next = this.next();
    const answered = QUESTIONS.filter((question) => this.answers.has(question.id)).length;
    return {
      status: this.status,
      trainee: { firstName: "أحمد" },
      survey: { title: "استبيان رضا المتدربين", course: "PMP Course Online - 5874" },
      progress: { answered, total: QUESTIONS.length },
      question: next && {
        questionId: next.id,
        position: answered + 1,
        of: QUESTIONS.length,
        text: next.text,
        hint: null,
        type: next.type,
        required: next.required,
        answerWith: ANSWER_WITH[next.type],
        ...(next.type === "rating" ? { scale: { min: 1, max: 5, low: "ضعيف جدًا", high: "ممتاز" } } : {}),
        ...(next.type === "nps" ? { scale: { min: 0, max: 10, low: "غير محتمل إطلاقًا", high: "محتمل جدًا" } } : {}),
        ...(next.options.length ? { options: next.options } : {}),
      },
    };
  }

  private check(question: Question, input: Record<string, unknown>): { value: unknown } | { error: string } {
    const n = input["number"];
    switch (question.type) {
      case "rating":
      case "nps": {
        const [low, high] = question.type === "rating" ? [1, 5] : [0, 10];
        return typeof n === "number" && Number.isInteger(n) && n >= low && n <= high
          ? { value: n }
          : { error: `Send "number" as a whole number from ${low} to ${high}.` };
      }
      case "choice":
        return question.options.some((option) => option.id === input["optionId"])
          ? { value: input["optionId"] }
          : { error: `Send "optionId", one of: ${question.options.map((option) => option.id).join(", ")}.` };
      case "multiple": {
        const ids = Array.isArray(input["optionIds"]) ? (input["optionIds"] as unknown[]) : [];
        return ids.length && ids.every((id) => question.options.some((option) => option.id === id))
          ? { value: [...new Set(ids)] }
          : { error: `Send "optionIds", one or more of: ${question.options.map((option) => option.id).join(", ")}.` };
      }
      case "course":
        if (typeof input["courseId"] === "number") return { value: { product: input["courseId"] } };
        return typeof input["text"] === "string" && input["text"].trim()
          ? { value: { text: input["text"].trim() } }
          : { error: 'Send "courseId" from survey_search_courses, or "text" with the course the trainee named.' };
      default:
        return typeof input["text"] === "string" && input["text"].trim()
          ? { value: input["text"].trim() }
          : { error: 'Send "text" with the trainee\'s answer.' };
    }
  }

  /** Routes one HTTP tool call the way the hub does, by path. */
  handle(path: string, input: Record<string, unknown>): unknown {
    if (input["session"] !== SESSION) {
      this.badSessions += 1;
      return {
        error:
          '"session" is not valid. Copy it exactly from the <survey_session> tag of the trainee\'s latest message.',
      };
    }
    if (path.endsWith("/state")) {
      this.calls.push({ tool: "survey_get_state" });
      return this.state();
    }
    if (path.endsWith("/courses")) {
      const query = String(input["query"] ?? "");
      this.calls.push({ tool: "survey_search_courses", query });
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return { courses: COURSES.filter((course) => words.some((word) => course.name.toLowerCase().includes(word))) };
    }
    if (this.status === "completed" || this.status === "opted_out")
      return { saved: false, error: "No survey is open in this conversation." };
    if (path.endsWith("/stop")) {
      this.calls.push({ tool: "survey_stop", reason: String(input["reason"] ?? "") });
      this.status = "opted_out";
      return { stopped: true, message: "The survey is closed and the trainee will not be reminded." };
    }
    const questionId = Number(input["questionId"]);
    const question = QUESTIONS.find((item) => item.id === questionId);
    if (path.endsWith("/skip")) {
      this.calls.push({ tool: "survey_skip", questionId });
      if (!question) return { skipped: false, error: `Question ${questionId} is not in this survey.` };
      if (question.required) return { skipped: false, error: "This question is required; ask it again briefly." };
      this.skipped.add(questionId);
      return this.after({ skipped: true });
    }
    if (!question)
      return { saved: false, error: `Question ${questionId} is not in this survey. Call survey_get_state.` };
    const checked = this.check(question, input);
    this.calls.push({
      tool: "survey_answer",
      questionId,
      value: "value" in checked ? checked.value : input,
      saved: "value" in checked,
    });
    if ("error" in checked) return { saved: false, error: checked.error };
    this.answers.set(questionId, checked.value);
    this.skipped.delete(questionId);
    this.status = "in_progress";
    return this.after({ saved: true });
  }

  private after(result: Record<string, unknown>) {
    if (!this.next()) {
      this.status = "completed";
      return {
        ...result,
        completed: true,
        status: "completed",
        message: "The survey is complete. Thank the trainee briefly.",
      };
    }
    return { ...result, ...this.state() };
  }
}

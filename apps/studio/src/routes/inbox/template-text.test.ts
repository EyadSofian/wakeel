import { expect, test } from "vitest";
import { matches, previewTemplate } from "./template-text";

const t = { header: null, body: "أهلا {{1}}، ميعادك {{ 2 }}", footer: "Engosoft" };

test("filled values replace their braces; an empty one stays visible", () => {
  expect(previewTemplate(t, { "1": " منى\n" })).toBe("أهلا منى، ميعادك {{ 2 }}\n\nEngosoft");
  expect(previewTemplate(t, { "1": "$&", "2": "5" })).toBe("أهلا $&، ميعادك 5\n\nEngosoft");
});

test("search looks in the name and the text", () => {
  const template = { ...t, name: "order_update" } as Parameters<typeof matches>[0];
  expect(["ORDER", "ميعادك", ""].map((s) => matches(template, s))).toEqual([true, true, true]);
  expect(matches(template, "refund")).toBe(false);
});

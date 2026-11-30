import { describe, expect, test } from "vitest";
import { cardRows, isPriceRow } from "../src/conversation/MessageBubble";

describe("card rows", () => {
  test("a price has a number and a currency; a duration that starts with a number is not a price", () => {
    const rows = cardRows(
      "يؤهلك لاختبار: CMRP\nالمدة: 11 ساعة تدريبية معتمدة في السلامة والصحة المهنية\nمسجّل: 5,000 جنيه بدلاً من 10,000 جنيه\nOnline: 1,200 SAR",
    );
    expect(rows?.map(isPriceRow)).toEqual([false, false, true, true]);
  });

  test("Arabic-Indic digits and mixed direction still read as a price", () => {
    const [row] = cardRows("أونلاين: ٣٬٥٠٠ ريال · أقرب دفعة 10 ديسمبر") ?? [];
    expect(row && isPriceRow(row)).toBe(true);
    expect(row?.detail).toBe("أقرب دفعة 10 ديسمبر");
  });
});

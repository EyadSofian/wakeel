import { describe, expect, test } from "vitest";
import { assessPassword } from "../src/password-strength";

const MIN = 8;

describe("the meter never contradicts the server", () => {
  /*
   * The rule the API enforces is length, and only length. A meter that calls an acceptable
   * password "invalid" would be telling the user the form will fail when it will not — so
   * `meetsMinimum` tracks the server's rule exactly, whatever the band says about quality.
   */
  test.each([
    ["abcdefgh", true],
    ["abcdefg", false],
    ["password", true],
    ["12345678", true],
    ["aB3$aB3$aB3$", true],
  ])("%s meets the minimum: %s", (value, expected) => {
    expect(assessPassword(value, MIN).meetsMinimum).toBe(expected);
  });

  test("anything at or past the minimum is never reported as too short", () => {
    for (let n = MIN; n < MIN + 20; n++) {
      expect(assessPassword("a".repeat(n), MIN).band).not.toBe("tooShort");
    }
  });

  test("anything below it always is", () => {
    for (let n = 1; n < MIN; n++) {
      expect(assessPassword("a".repeat(n), MIN).band).toBe("tooShort");
    }
  });
});

describe("the bands", () => {
  test("an empty field shows nothing", () => {
    expect(assessPassword("", MIN)).toEqual({ band: "empty", fill: 0, meetsMinimum: false });
  });

  test("a bare minimum of one class is weak", () => {
    expect(assessPassword("kitchens", MIN).band).toBe("weak");
  });

  test.each(["password", "Password1", "12345678", "qwertyuiop", "P@ssw0rd", "iloveyou"])(
    "%s is a common password, so weak however it looks",
    (value) => {
      expect(assessPassword(value, MIN).band).toBe("weak");
    },
  );

  test.each(["aaaaaaaaaaaa", "abcdefghij", "98765432", "asdfghjkl", "abcabcabcabc", "Zz9!Zz9!Zz9!"])(
    "%s is a pattern, so weak",
    (value) => {
      expect(assessPassword(value, MIN).band).toBe("weak");
    },
  );

  test("the four bands rise with length and variety, and the bar fills in quarters", () => {
    expect(assessPassword("kitchens", MIN)).toMatchObject({ band: "weak", fill: 0.25 });
    expect(assessPassword("kitchen tables", MIN)).toMatchObject({ band: "fair", fill: 0.5 });
    expect(assessPassword("Kitchen tables 9", MIN)).toMatchObject({ band: "good", fill: 0.75 });
    expect(assessPassword("Kitchen tables, 9 chairs", MIN)).toMatchObject({ band: "strong", fill: 1 });
  });

  /*
   * Length beats variety. "P@ssw0rd" is the password everyone thinks is strong; a long passphrase
   * of plain words genuinely is. The meter should not teach the first habit.
   */
  test("a long passphrase outranks a short password with symbols", () => {
    const passphrase = assessPassword("correct horse battery staple", MIN);
    const fiddly = assessPassword("P@ssw0rd", MIN);
    expect(passphrase.fill).toBeGreaterThan(fiddly.fill);
  });

  test("more length raises the band", () => {
    expect(assessPassword("kitchens", MIN).band).toBe("weak");
    expect(assessPassword("kitchen table and four chairs", MIN).band).not.toBe("weak");
  });

  test("fill is always between 0 and 1", () => {
    for (const value of ["", "a", "abcdefgh", "a".repeat(200), "aB3$".repeat(50)]) {
      const { fill } = assessPassword(value, MIN);
      expect(fill).toBeGreaterThanOrEqual(0);
      expect(fill).toBeLessThanOrEqual(1);
    }
  });

  test("the bar always moves while a short password is being typed", () => {
    const one = assessPassword("a", MIN).fill;
    const four = assessPassword("abcd", MIN).fill;
    expect(four).toBeGreaterThan(one);
  });
});

describe("it is a pure function of its input", () => {
  test("the same value always assesses the same", () => {
    expect(assessPassword("abcdefgh", MIN)).toEqual(assessPassword("abcdefgh", MIN));
  });

  test("a different minimum changes the verdict, not the function", () => {
    expect(assessPassword("kitchens", 12).band).toBe("tooShort");
    expect(assessPassword("kitchens", 8).band).toBe("weak");
  });
});

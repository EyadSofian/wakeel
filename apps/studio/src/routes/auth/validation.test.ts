import { describe, expect, test } from "vitest";
import { en } from "../../i18n/messages/en";
import { MIN_PASSWORD_LENGTH, validateSignIn, validateSignUp } from "./validation";

const good = { name: "Layla", email: "layla@example.test", password: "correct horse", confirm: "correct horse" };

describe("validateSignUp", () => {
  test("accepts a complete, consistent form", () => {
    expect(validateSignUp(good)).toEqual({});
  });

  test("every key it can return exists in the catalogue", () => {
    const problems = validateSignUp({ name: "", email: "nope", password: "short", confirm: "" });
    for (const key of Object.values(problems)) expect(en[key]).toBeTypeOf("string");
  });

  describe("name", () => {
    test.each([
      ["empty", ""],
      ["only spaces", "   "],
    ])("%s is required", (_l, name) => {
      expect(validateSignUp({ ...good, name }).name).toBe("auth.error.required");
    });

    test("an Arabic name is accepted", () => {
      expect(validateSignUp({ ...good, name: "ليلى" }).name).toBeUndefined();
    });
  });

  describe("email", () => {
    test("empty is required", () => {
      expect(validateSignUp({ ...good, email: "" }).email).toBe("auth.error.required");
    });

    test.each(["nope", "a@b", "a b@c.test", "@example.test", "layla@", "layla@@example.test"])(
      "%s is rejected",
      (email) => {
        expect(validateSignUp({ ...good, email }).email).toBe("auth.error.invalidEmail");
      },
    );

    test.each(["a@b.co", "first.last+tag@sub.example.test", "ليلى@example.test"])("%s is accepted", (email) => {
      expect(validateSignUp({ ...good, email }).email).toBeUndefined();
    });

    test("surrounding spaces do not make a valid address invalid", () => {
      expect(validateSignUp({ ...good, email: "  layla@example.test  " }).email).toBeUndefined();
    });
  });

  describe("password", () => {
    test("empty is required", () => {
      expect(validateSignUp({ ...good, password: "", confirm: "" }).password).toBe("auth.error.required");
    });

    test(`under ${MIN_PASSWORD_LENGTH} characters is too short`, () => {
      const password = "a".repeat(MIN_PASSWORD_LENGTH - 1);
      expect(validateSignUp({ ...good, password, confirm: password }).password).toBe("auth.error.passwordTooShort");
    });

    test(`exactly ${MIN_PASSWORD_LENGTH} characters is accepted`, () => {
      const password = "a".repeat(MIN_PASSWORD_LENGTH);
      expect(validateSignUp({ ...good, password, confirm: password }).password).toBeUndefined();
    });

    test("spaces count as characters and are not trimmed away", () => {
      const password = "        ";
      expect(validateSignUp({ ...good, password, confirm: password }).password).toBeUndefined();
    });
  });

  describe("confirm", () => {
    test("empty is required", () => {
      expect(validateSignUp({ ...good, confirm: "" }).confirm).toBe("auth.error.required");
    });

    test("a mismatch is reported", () => {
      expect(validateSignUp({ ...good, confirm: "something else" }).confirm).toBe("auth.error.passwordMismatch");
    });

    test("differing only by case is still a mismatch", () => {
      expect(validateSignUp({ ...good, confirm: good.password.toUpperCase() }).confirm).toBe(
        "auth.error.passwordMismatch",
      );
    });

    test("differing only by trailing space is still a mismatch", () => {
      expect(validateSignUp({ ...good, confirm: `${good.password} ` }).confirm).toBe("auth.error.passwordMismatch");
    });

    test("a short password reports length once, not length and mismatch together", () => {
      const problems = validateSignUp({ ...good, password: "short", confirm: "different" });
      expect(problems.password).toBe("auth.error.passwordTooShort");
      expect(problems.confirm).toBeUndefined();
    });
  });
});

describe("validateSignIn", () => {
  test("accepts a filled form", () => {
    expect(validateSignIn({ email: "layla@example.test", password: "x" })).toEqual({});
  });

  test("requires both fields", () => {
    expect(validateSignIn({ email: "", password: "" })).toEqual({
      email: "auth.error.required",
      password: "auth.error.required",
    });
  });

  test("rejects a malformed address", () => {
    expect(validateSignIn({ email: "nope", password: "x" }).email).toBe("auth.error.invalidEmail");
  });

  test("does not judge the length of an existing password", () => {
    expect(validateSignIn({ email: "layla@example.test", password: "a" }).password).toBeUndefined();
  });
});

import { describe, expect, test } from "vitest";
import { en } from "../../i18n/messages/en";
import { providerProblem } from "./provider-error";

describe("providerProblem", () => {
  /*
   * The exact string better-auth redirected with in production on 2026-12-11, taken from the
   * address bar: it spells the code with spaces, which arrive as `+`.
   */
  test.each([["account not linked"], ["account+not+linked"], ["account_not_linked"], ["ACCOUNT_NOT_LINKED"]])(
    "%s is the unlinked account, however it is spelled",
    (code) => {
      expect(providerProblem(code).title).toBe("auth.provider.notLinked");
    },
  );

  test("a cancelled consent screen is not reported as our failure", () => {
    expect(providerProblem("access_denied").title).toBe("auth.provider.declined");
  });

  test("a stale or replayed callback asks for another attempt", () => {
    for (const code of ["state_mismatch", "state_not_found", "please_restart_the_process"]) {
      expect(providerProblem(code).title).toBe("auth.provider.expired");
    }
  });

  test("a code we have never seen still says something", () => {
    expect(providerProblem("some_future_code_from_better_auth").title).toBe("auth.provider.failed");
  });

  test("an empty code is treated as an unknown failure, not as a blank banner", () => {
    expect(providerProblem("").title).toBe("auth.provider.failed");
  });

  /*
   * Red is for what broke. The unlinked account and a declined consent screen are neither: one is
   * "confirm your address and Google will work", the other is the person's own choice. Shown in
   * red they outweighed the primary action on a screen whose whole point is signing in.
   */
  test.each([
    ["account not linked", "warning"],
    ["access_denied", "warning"],
    ["signup_disabled", "warning"],
    ["state_mismatch", "error"],
    ["please_restart_the_process", "error"],
    ["something we have never seen", "error"],
  ])("%s is shown as %s", (code, tone) => {
    expect(providerProblem(code).tone).toBe(tone);
  });

  test("every message it can name exists in the catalogue", () => {
    const codes = ["account not linked", "signup_disabled", "state_mismatch", "access_denied", "anything else"];
    for (const code of codes) {
      const problem = providerProblem(code);
      expect(en[problem.title], `title for ${code}`).toBeTypeOf("string");
      expect(en[problem.fix], `fix for ${code}`).toBeTypeOf("string");
    }
  });

  test("no message ends in an exclamation mark, and each fix is a sentence", () => {
    for (const code of ["account not linked", "access_denied", "state_mismatch", "signup_disabled", "unknown"]) {
      const problem = providerProblem(code);
      expect(en[problem.title]).not.toContain("!");
      expect(en[problem.fix].endsWith("."), `${problem.fix} ends in a full stop`).toBe(true);
    }
  });
});

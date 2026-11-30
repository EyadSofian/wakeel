import { beforeEach, describe, expect, test } from "vitest";
import { consumeSignOut, markSignOut } from "./sign-out-intent";

describe("sign-out intent", () => {
  beforeEach(() => {
    // Drain whatever a previous test left, so each starts from "nothing claimed".
    consumeSignOut();
  });

  test("nothing is claimed until someone signs out", () => {
    expect(consumeSignOut()).toBe(false);
  });

  test("a deliberate sign-out is claimed once", () => {
    markSignOut();
    expect(consumeSignOut()).toBe(true);
  });

  test("it does not stay claimed, so a later expiry is still called an expiry", () => {
    // Without this, one sign-out would silence the session-expired notice on the next timeout —
    // the user would be sent to sign in with no explanation at all.
    markSignOut();
    consumeSignOut();
    expect(consumeSignOut()).toBe(false);
  });

  test("marking twice still only answers once", () => {
    markSignOut();
    markSignOut();
    expect(consumeSignOut()).toBe(true);
    expect(consumeSignOut()).toBe(false);
  });
});

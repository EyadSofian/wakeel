import { describe, expect, test } from "vitest";
import { billingWorkspaceFor } from "./account-billing";

describe("billingWorkspaceFor", () => {
  test.each<[string, string | undefined, { id: string }[] | undefined, string | undefined]>([
    ["the workspace on screen wins", "ws_b", [{ id: "ws_a" }, { id: "ws_b" }], "ws_b"],
    ["inside a workspace the list is not needed", "ws_b", undefined, "ws_b"],
    ["outside one, the first workspace", undefined, [{ id: "ws_a" }, { id: "ws_b" }], "ws_a"],
    ["no workspace: no entry", undefined, [], undefined],
    ["the list has not answered: no entry yet", undefined, undefined, undefined],
  ])("%s", (_name, current, list, expected) => {
    expect(billingWorkspaceFor(current, list)).toBe(expected);
  });
});

import { describe, expect, test } from "vitest";
import { keys } from "./keys";

/** Invalidating a module's root must reach its lists and its details, and nobody else's. */
describe("query keys", () => {
  const startsWith = (key: readonly unknown[], root: readonly unknown[]) => root.every((part, i) => key[i] === part);

  test("every list and detail sits under its module's root", () => {
    expect(startsWith(keys.users.list("a", undefined), keys.users.all)).toBe(true);
    expect(startsWith(keys.users.detail("usr_1"), keys.users.all)).toBe(true);
    expect(startsWith(keys.workspaces.detail("ws_1"), keys.workspaces.all)).toBe(true);
    expect(startsWith(keys.workspaces.orders("ws_1"), keys.workspaces.all)).toBe(true);
    expect(startsWith(keys.plans.history("business"), keys.plans.all)).toBe(true);
    expect(startsWith(keys.overview.activity(), keys.overview.all)).toBe(true);
  });

  test("different modules never share a root", () => {
    const roots = [keys.overview, keys.users, keys.workspaces, keys.admins, keys.audit, keys.plans, keys.subscriptions];
    expect(new Set(roots.map((r) => r.all[0])).size).toBe(roots.length);
  });

  test("a different search or cursor is a different key", () => {
    expect(keys.users.list("a", undefined)).not.toEqual(keys.users.list("b", undefined));
    expect(keys.users.list("a", undefined)).not.toEqual(keys.users.list("a", "usr_9"));
  });
});

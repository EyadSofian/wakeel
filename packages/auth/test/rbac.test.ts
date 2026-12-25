import { readFileSync } from "node:fs";
import { WORKSPACE_ROLES, type WorkspaceRole } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import {
  can,
  checkAccessChange,
  checkInvite,
  checkRemoval,
  checkRoleChange,
  type Holder,
  holds,
  PERMISSION_NAMES,
  type PERMISSIONS,
  permissionsHeld,
  permissionsOf,
  renderPermissionTable,
  SIDE_AREAS,
} from "../src/rbac";

/**
 * Task 1.3: every permission × role. The expected grid is written out here on purpose, separately
 * from the matrix, so changing who may do what takes an edit in two places and shows in review.
 * Columns: owner, admin, builder, agent, viewer.
 */
const EXPECTED = `
workspace.read      Y Y Y Y Y
workspace.update    Y Y . . .
workspace.delete    Y . . . .
member.read         Y Y Y Y Y
member.invite       Y Y . . .
member.update_role  Y Y . . .
member.remove       Y Y . . .
api_key.read        Y Y . . .
api_key.create      Y Y . . .
api_key.revoke      Y Y . . .
secret.read         Y Y . . .
secret.write        Y Y . . .
audit.read          Y Y . . .
usage.read          Y Y . . .
billing.manage      Y . . . .
bot.read            Y Y Y Y Y
bot.create          Y Y Y . .
bot.update          Y Y Y . .
bot.delete          Y Y Y . .
bot.publish         Y Y Y . .
connection.read     Y Y Y . .
connection.manage   Y Y Y . .
integration.read    Y Y Y . .
integration.manage  Y Y Y . .
conversation.read   Y Y Y Y Y
eval.run            Y Y Y . .
inbox.read          Y Y Y Y Y
inbox.reply         Y Y Y Y .
inbox.assign        Y Y . . .
inbox.manage_channels Y Y . . .
contact.read        Y Y Y Y Y
contact.write       Y Y Y Y .
crm.read            Y Y Y Y Y
crm.write           Y Y Y Y .
crm.override        Y Y . . .
crm.configure       Y Y . . .
task.read           Y Y Y Y Y
task.write          Y Y Y Y .
task.manage         Y Y . . .
ticket.read         Y Y Y Y Y
ticket.write        Y Y Y Y .
`
  .trim()
  .split("\n")
  .map((line) => line.trim().split(/\s+/))
  .map(([permission, ...cells]) => ({ permission: permission ?? "", cells }));

/** Line endings are a property of the checkout, not of the content being compared. */
const normaliseEol = (text: string): string => text.split("\r\n").join("\n");

describe("permission matrix", () => {
  test("lists exactly the expected permissions, in order", () => {
    expect(PERMISSION_NAMES).toEqual(EXPECTED.map((r) => r.permission));
  });

  const cases = EXPECTED.flatMap(({ permission, cells }) =>
    WORKSPACE_ROLES.map((role, i) => [permission, role, cells[i] === "Y"] as const),
  );
  test.each(cases)("%s for %s is %s", (permission, role, allowed) => {
    expect(can(role, permission as keyof typeof PERMISSIONS)).toBe(allowed);
  });

  test("a higher role holds every permission of a lower one", () => {
    for (let i = 1; i < WORKSPACE_ROLES.length; i++) {
      const higher = WORKSPACE_ROLES[i - 1] as WorkspaceRole;
      const lower = WORKSPACE_ROLES[i] as WorkspaceRole;
      for (const p of permissionsOf(lower)) expect(can(higher, p), `${higher} ${p}`).toBe(true);
    }
  });

  test("a viewer can only read", () => {
    for (const p of permissionsOf("viewer")) expect(p).toMatch(/\.read$/);
  });

  test("docs/security/rbac.md shows the same matrix", () => {
    const doc = readFileSync(new URL("../../../docs/security/rbac.md", import.meta.url), "utf8");
    // A Windows checkout with core.autocrlf writes CRLF, while the table is generated with LF, so
    // the comparison has to be line-ending agnostic. The assertion is unchanged: the whole matrix,
    // every row, in order, must still be present in the document.
    expect(normaliseEol(doc)).toContain(normaliseEol(renderPermissionTable()));
  });
});

describe("role changes", () => {
  test.each([
    // actor, from, to, owners, result
    ["owner", "viewer", "owner", 1, undefined],
    ["owner", "owner", "admin", 2, undefined],
    ["owner", "owner", "admin", 1, "last_owner"],
    ["owner", "admin", "viewer", 1, undefined],
    ["admin", "viewer", "builder", 1, undefined],
    ["admin", "builder", "admin", 1, undefined],
    ["admin", "viewer", "owner", 1, "owner_only"],
    ["admin", "owner", "admin", 2, "owner_only"],
    ["builder", "viewer", "builder", 1, "not_allowed"],
    ["viewer", "viewer", "builder", 1, "not_allowed"],
  ] as const)("%s changing %s → %s with %i owner(s): %s", (actorRole, from, to, ownerCount, result) => {
    expect(checkRoleChange({ actorRole, from, to, ownerCount })).toBe(result);
  });
});

describe("removals", () => {
  test.each([
    ["owner", "owner", 2, undefined],
    ["owner", "owner", 1, "last_owner"],
    ["owner", "viewer", 1, undefined],
    ["admin", "admin", 1, undefined],
    ["admin", "owner", 2, "owner_only"],
    ["builder", "viewer", 1, "not_allowed"],
  ] as const)("%s removing a %s with %i owner(s): %s", (actorRole, targetRole, ownerCount, result) => {
    expect(checkRemoval({ actorRole, targetRole, ownerCount })).toBe(result);
  });
});

describe("invites", () => {
  test.each([
    ["owner", "owner", undefined],
    ["owner", "viewer", undefined],
    ["admin", "admin", undefined],
    ["admin", "owner", "owner_only"],
    ["builder", "viewer", "not_allowed"],
    ["viewer", "viewer", "not_allowed"],
  ] as const)("%s inviting a %s: %s", (actor, role, result) => {
    expect(checkInvite(actor, role)).toBe(result);
  });
});

/** ADR-136: a member's access narrows the role to one side of the workspace. */
describe("access to the two sides", () => {
  const admin = (access: Holder["access"]): Holder => ({ role: "admin", access });

  test("every permission is on exactly one side, or shared", () => {
    const areas = Object.values(SIDE_AREAS).flat() as string[];
    expect(new Set(areas).size).toBe(areas.length);
    for (const p of PERMISSION_NAMES) expect(areas, p).toContain(p.slice(0, p.indexOf(".")));
  });

  test("with both sides, a member holds exactly what the role holds", () => {
    for (const role of WORKSPACE_ROLES) expect(permissionsHeld({ role, access: "all" })).toEqual(permissionsOf(role));
  });

  test("Desk only: no agent, and no way to read what an agent did", () => {
    const held = permissionsHeld(admin("desk"));
    expect(held.filter((p) => /^(bot|connection|integration|conversation|eval|usage)\./.test(p))).toEqual([]);
    expect(held).toEqual(
      expect.arrayContaining(["inbox.read", "crm.write", "task.read", "member.read", "secret.read"]),
    );
  });

  test("Studio only: no customer, deal or task", () => {
    const held = permissionsHeld(admin("studio"));
    expect(held.filter((p) => /^(inbox|contact|crm|task)\./.test(p))).toEqual([]);
    expect(held).toEqual(expect.arrayContaining(["bot.publish", "conversation.read", "usage.read"]));
  });

  test("access never adds to a role", () => {
    for (const role of WORKSPACE_ROLES)
      for (const access of ["studio", "desk"] as const)
        for (const p of permissionsHeld({ role, access })) expect(can(role, p), `${role} ${access} ${p}`).toBe(true);
  });

  test("an owner is never narrowed, whatever the row says", () => {
    expect(permissionsHeld({ role: "owner", access: "desk" })).toEqual(permissionsOf("owner"));
    expect(holds({ role: "owner", access: "studio" }, "inbox.read")).toBe(true);
  });

  test.each([
    ["an owner narrows an admin", { role: "owner", access: "all" }, false, "admin", "desk", undefined],
    ["an admin narrows a builder", admin("all"), false, "builder", "studio", undefined],
    ["an admin of one side gives that side", admin("desk"), false, "agent", "desk", undefined],
    ["an admin of one side cannot give the other", admin("desk"), false, "agent", "studio", "not_allowed"],
    ["an admin of one side cannot give both", admin("desk"), false, "agent", "all", "not_allowed"],
    ["nobody changes their own", admin("all"), true, "admin", "desk", "not_allowed"],
    ["an owner cannot be narrowed", { role: "owner", access: "all" }, false, "owner", "desk", "owner_only"],
    ["a builder changes nobody", { role: "builder", access: "all" }, false, "viewer", "desk", "not_allowed"],
  ] as const)("%s", (_name, actor, self, targetRole, to, denial) => {
    expect(checkAccessChange({ actor, self, targetRole, to })).toBe(denial);
  });

  test("an invitation cannot open a side the inviter lacks, nor narrow an owner", () => {
    expect(checkInvite("admin", "agent", { mine: "desk", theirs: "desk" })).toBeUndefined();
    expect(checkInvite("admin", "agent", { mine: "desk", theirs: "all" })).toBe("not_allowed");
    expect(checkInvite("owner", "owner", { mine: "all", theirs: "desk" })).toBe("owner_only");
  });
});

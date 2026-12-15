import { describe, expect, test } from "vitest";
import {
  ADMIN_PERMISSIONS,
  type AdminContext,
  type AdminDecision,
  AdminRoleRecord,
  adminDecision,
  BUILTIN_SUPERADMIN_KEY,
  permissionsOf,
  roleWithin,
} from "../src/admin";

const role = (key: string, permissions: readonly string[], isBuiltin = false) =>
  AdminRoleRecord.parse({
    id: "arol_00000000000000000000000001",
    key,
    name: key,
    description: "",
    permissions,
    isBuiltin,
  });

/** The refusal code, or undefined when allowed: narrows the union so a test can read it. */
const codeOf = (d: AdminDecision) => (d.allowed ? undefined : d.code);

const support = role("support", ["users.read", "trials.read", "trials.extend"], true);
const superadmin = role(BUILTIN_SUPERADMIN_KEY, [], true);

const ctx = (over: Partial<AdminContext> = {}): AdminContext => ({
  userId: "usr_00000000000000000000000001",
  twoFactorEnabled: true,
  role: support,
  revoked: false,
  ...over,
});

describe("the permission catalogue", () => {
  test("every permission is a dotted lower-case key, so a typo cannot pass as a new one", () => {
    for (const p of ADMIN_PERMISSIONS) expect(p).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
  });

  test("there is no wildcard permission to grant by accident", () => {
    expect(ADMIN_PERMISSIONS).not.toContain("*");
    for (const p of ADMIN_PERMISSIONS) expect(p).not.toContain("*");
  });

  test("a role may not be given a permission that is not in the catalogue", () => {
    expect(() => role("odd", ["not.areal"])).toThrow();
  });

  test("the catalogue has no duplicates", () => {
    expect(new Set(ADMIN_PERMISSIONS).size).toBe(ADMIN_PERMISSIONS.length);
  });
});

describe("default deny", () => {
  test("a permission the role does not list is refused", () => {
    expect(adminDecision(ctx(), "plans.publish")).toEqual({ allowed: false, code: "admin_forbidden" });
  });

  test("a permission the role lists is allowed", () => {
    expect(adminDecision(ctx(), "trials.extend")).toEqual({ allowed: true });
  });

  /*
   * Nobody is an administrator by default. This is the case that matters most: a signed-in customer
   * with no grant must be refused, not merely shown less.
   */
  test("a signed-in person with no grant is refused everything", () => {
    for (const p of ADMIN_PERMISSIONS) {
      expect(adminDecision(ctx({ role: undefined }), p)).toEqual({ allowed: false, code: "admin_forbidden" });
    }
  });

  test("a revoked grant is refused everything, even though the role still says yes", () => {
    for (const p of ADMIN_PERMISSIONS) {
      expect(adminDecision(ctx({ revoked: true }), p).allowed).toBe(false);
    }
  });
});

describe("two-factor is required, always", () => {
  test("an administrator without two-factor is refused, with a code that says why", () => {
    expect(adminDecision(ctx({ twoFactorEnabled: false }), "trials.extend")).toEqual({
      allowed: false,
      code: "admin_mfa_required",
    });
  });

  /*
   * Including the superadmin. The bootstrap admin has to enrol before they can do anything, or the
   * strongest account on the platform would be the one exempt from the rule.
   */
  test("the superadmin is not exempt", () => {
    expect(adminDecision(ctx({ role: superadmin, twoFactorEnabled: false }), "plans.publish")).toEqual({
      allowed: false,
      code: "admin_mfa_required",
    });
  });

  test("missing two-factor is reported before a missing permission, because it is the fixable one", () => {
    expect(codeOf(adminDecision(ctx({ twoFactorEnabled: false }), "plans.publish"))).toBe("admin_mfa_required");
  });

  /*
   * A person with no grant at all is told "forbidden", not "enrol in two-factor": the second would
   * tell any signed-in customer that enrolling is the only thing between them and the Back Office.
   */
  test("a non-administrator is never told to enrol", () => {
    expect(codeOf(adminDecision(ctx({ role: undefined, twoFactorEnabled: false }), "users.read"))).toBe(
      "admin_forbidden",
    );
  });
});

describe("the built-in superadmin", () => {
  test("holds every permission without listing any", () => {
    expect(superadmin.permissions).toEqual([]);
    for (const p of ADMIN_PERMISSIONS) expect(adminDecision(ctx({ role: superadmin }), p)).toEqual({ allowed: true });
  });

  /*
   * The authority comes from the built-in key, not from a '*' in the array. A stored wildcard could
   * be widened by a careless edit of a non-built-in role; a key cannot be, because the API refuses
   * writes to built-in roles and no other role may use this key.
   */
  test("a non-built-in role cannot borrow the superadmin key", () => {
    const impostor = role(BUILTIN_SUPERADMIN_KEY, [], false);
    expect(adminDecision(ctx({ role: impostor }), "plans.publish")).toEqual({
      allowed: false,
      code: "admin_forbidden",
    });
  });

  test("permissionsOf expands the built-in superadmin and nothing else", () => {
    expect(permissionsOf(superadmin)).toEqual([...ADMIN_PERMISSIONS]);
    expect(permissionsOf(support)).toEqual(["users.read", "trials.read", "trials.extend"]);
    expect(permissionsOf(undefined)).toEqual([]);
  });
});

describe("self-escalation", () => {
  /*
   * The brief's hard requirement: administrative access must not be obtainable by changing a
   * client-side role. Nothing in the decision reads anything the browser can send — it takes the
   * stored role and the stored two-factor flag, both server-side — so there is no field to forge.
   * This test pins the shape of the input so a later change cannot quietly add one.
   */
  test("the decision input carries nothing a client could supply", () => {
    expect(Object.keys(ctx()).sort()).toEqual(["revoked", "role", "twoFactorEnabled", "userId"]);
  });

  test("granting admin access is itself a permission, and support does not have it", () => {
    expect(ADMIN_PERMISSIONS).toContain("admins.write");
    expect(adminDecision(ctx(), "admins.write").allowed).toBe(false);
  });
});

describe("the role ceiling", () => {
  const billing = role("billing", ["users.read", "plans.read", "plans.write", "admins.write"], true);
  const reader = role("readonly", ["users.read", "plans.read"], true);
  const copycat = role(BUILTIN_SUPERADMIN_KEY, [...ADMIN_PERMISSIONS], false);

  test("a superadmin may grant every role, including superadmin", () => {
    for (const target of [superadmin, support, billing, reader]) expect(roleWithin(superadmin, target)).toBe(true);
  });

  test("a role may grant a role whose permissions it holds, and no other", () => {
    expect(roleWithin(billing, reader)).toBe(true);
    expect(roleWithin(billing, billing)).toBe(true);
    // support can extend trials, which billing cannot: granting it would hand out more than billing has.
    expect(roleWithin(billing, support)).toBe(false);
  });

  test("only the built-in superadmin may grant superadmin, whatever else a role holds", () => {
    const everything = role("everything", [...ADMIN_PERMISSIONS]);
    expect(roleWithin(everything, superadmin)).toBe(false);
    expect(roleWithin(everything, copycat)).toBe(true);
    expect(roleWithin(copycat, superadmin)).toBe(false);
  });

  test("nobody without a role is within anything", () => {
    expect(roleWithin(undefined, reader)).toBe(false);
  });
});

/**
 * Platform administration: the permission catalogue and the one function that decides access
 * (ADR-078 §§1–3).
 *
 * This lives in contracts, not in the api, because the api and the Back Office must agree on what
 * the permission keys are, and because the decision is worth testing without a server. The
 * **decision is only ever made on the server**: nothing here reads a request body, a header or a
 * cookie, and `AdminContext` is assembled from stored rows. There is no administrative claim a
 * browser can send, so there is no client-side role to change.
 */
import { z } from "zod";
import { AdminRoleId } from "./common";

/**
 * Every administrative permission. Default-deny: a key absent from an administrator's role is
 * refused, and there is no wildcard — see `BUILTIN_SUPERADMIN_KEY` for how "everything" is said.
 *
 * One key per capability rather than per screen, so a role can read trials without extending them.
 */
export const ADMIN_PERMISSIONS = [
  "overview.read",
  "users.read",
  "users.write",
  "workspaces.read",
  "workspaces.write",
  "trials.read",
  "trials.activate",
  "trials.extend",
  "trials.terminate",
  "plans.read",
  "plans.write",
  "plans.publish",
  "subscriptions.read",
  "subscriptions.grant",
  "subscriptions.revoke",
  "subscriptions.write",
  "integrations.read",
  "integrations.write",
  "admins.read",
  "admins.write",
  "audit.read",
  "settings.read",
  "settings.write",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const AdminPermissionSchema = z.enum(ADMIN_PERMISSIONS);

/**
 * The one role that holds every permission.
 *
 * Its authority comes from this key on a row marked `is_builtin`, not from a `'*'` stored in its
 * permission array. A stored wildcard is a value a later edit could put on another role by
 * accident; a built-in key cannot be borrowed, because the API refuses writes to built-in rows and
 * `admin_roles.key` is unique.
 */
export const BUILTIN_SUPERADMIN_KEY = "superadmin";

export const AdminRoleRecord = z.object({
  id: AdminRoleId,
  key: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "A role key is lower-case letters, digits and underscores"),
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).default(""),
  /** Validated against the catalogue, so a typo cannot be stored as a permission nobody has. */
  permissions: z.array(AdminPermissionSchema).readonly(),
  isBuiltin: z.boolean().default(false),
});
export type AdminRoleRecord = z.infer<typeof AdminRoleRecord>;

/**
 * What the server knows about the person asking, all of it from stored rows.
 *
 * `role` is undefined when there is no live `platform_admins` grant — which is every customer.
 */
export interface AdminContext {
  userId: string;
  /** `users.two_factor_enabled`. Required for every administrative action, with no exception. */
  twoFactorEnabled: boolean;
  role: AdminRoleRecord | undefined;
  /** True when the grant exists but has been revoked; the role is kept for the audit trail. */
  revoked: boolean;
}

export type AdminDecision = { allowed: true } | { allowed: false; code: "admin_forbidden" | "admin_mfa_required" };

/** True when this role is the real built-in superadmin, rather than a role that copied its key. */
const isSuperadmin = (role: AdminRoleRecord): boolean => role.isBuiltin && role.key === BUILTIN_SUPERADMIN_KEY;

/**
 * The permissions a role actually holds, with the built-in superadmin expanded.
 *
 * Used to tell the Back Office what to render. It is a convenience for the interface, never the
 * authority: every action calls `adminDecision` again on the server.
 */
export function permissionsOf(role: AdminRoleRecord | undefined): AdminPermission[] {
  if (role === undefined) return [];
  if (isSuperadmin(role)) return [...ADMIN_PERMISSIONS];
  return [...role.permissions];
}

/**
 * Whether this person may do this thing. The only administrative authorization in the system.
 *
 * Order matters. Someone with no grant is told `admin_forbidden` even when they also lack
 * two-factor: answering `admin_mfa_required` to any signed-in customer would tell them that
 * enrolling is the only thing between them and the Back Office. An administrator who is missing
 * two-factor is told so, because for them it is the one fixable thing.
 */
export function adminDecision(ctx: AdminContext, permission: AdminPermission): AdminDecision {
  if (ctx.role === undefined || ctx.revoked) return { allowed: false, code: "admin_forbidden" };
  if (!ctx.twoFactorEnabled) return { allowed: false, code: "admin_mfa_required" };
  if (isSuperadmin(ctx.role)) return { allowed: true };
  if (ctx.role.permissions.includes(permission)) return { allowed: true };
  return { allowed: false, code: "admin_forbidden" };
}

/**
 * Whether an administrator holding `actor` may give someone `target`, change it, or take it away.
 *
 * The ceiling is the actor's own authority: a role is within reach only when every permission it
 * holds is one the actor holds too, so `admins.write` cannot be used to hand out (or to strip from
 * somebody else) more than the actor could do themselves. The built-in superadmin is above every
 * ceiling but its own: only a superadmin may grant or revoke superadmin, because its authority is
 * "everything, including what is added to the catalogue later", which no permission list can match.
 */
export function roleWithin(actor: AdminRoleRecord | undefined, target: AdminRoleRecord): boolean {
  if (actor === undefined) return false;
  if (isSuperadmin(actor)) return true;
  if (isSuperadmin(target)) return false;
  const held = new Set(actor.permissions);
  return target.permissions.every((p) => held.has(p));
}

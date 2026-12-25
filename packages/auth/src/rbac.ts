import { type MemberAccess, WORKSPACE_ROLES, type WorkspaceRole } from "@wakeel/contracts";

/**
 * Who may do what in a workspace (task 1.3, threat T7). The matrix is data: one row per permission,
 * listing the roles that hold it. `docs/security/rbac.md` shows it as a table; a test keeps the two
 * in step. Rules that depend on who the target is (owners, the last owner) are in
 * `checkRoleChange` and `checkRemoval`, not here.
 *
 * Roles, from most to least powerful:
 * - owner: everything, including other owners and deleting the workspace.
 * - admin: runs the workspace (members, keys, secrets, settings) but cannot touch owners.
 * - builder: builds and ships bots; reads members; cannot manage people, keys or secrets.
 * - agent: staff who work the inbox and contacts (ADR-113); reads bots and conversations, cannot build.
 * - viewer: reads bots, conversations and traces; changes nothing.
 */
export const PERMISSIONS = {
  "workspace.read": ["owner", "admin", "builder", "agent", "viewer"],
  "workspace.update": ["owner", "admin"],
  "workspace.delete": ["owner"],

  "member.read": ["owner", "admin", "builder", "agent", "viewer"],
  "member.invite": ["owner", "admin"],
  "member.update_role": ["owner", "admin"],
  "member.remove": ["owner", "admin"],

  "api_key.read": ["owner", "admin"],
  "api_key.create": ["owner", "admin"],
  "api_key.revoke": ["owner", "admin"],

  "secret.read": ["owner", "admin"],
  "secret.write": ["owner", "admin"],

  "audit.read": ["owner", "admin"],
  "usage.read": ["owner", "admin"],
  // ADR-106: paying is the owner's; a subscription outlives any one admin.
  "billing.manage": ["owner"],

  "bot.read": ["owner", "admin", "builder", "agent", "viewer"],
  "bot.create": ["owner", "admin", "builder"],
  "bot.update": ["owner", "admin", "builder"],
  "bot.delete": ["owner", "admin", "builder"],
  "bot.publish": ["owner", "admin", "builder"],

  "connection.read": ["owner", "admin", "builder"],
  "connection.manage": ["owner", "admin", "builder"],

  // ADR-120: accounts of other systems (Odoo, Google Sheets, Zoho CRM) for connector cards.
  "integration.read": ["owner", "admin", "builder"],
  "integration.manage": ["owner", "admin", "builder"],

  "conversation.read": ["owner", "admin", "builder", "agent", "viewer"],
  "eval.run": ["owner", "admin", "builder"],

  // ADR-113: the native inbox and contacts. `agent` is staff who work conversations, not bots.
  "inbox.read": ["owner", "admin", "builder", "agent", "viewer"],
  "inbox.reply": ["owner", "admin", "builder", "agent"],
  "inbox.assign": ["owner", "admin"],
  "inbox.manage_channels": ["owner", "admin"],
  "contact.read": ["owner", "admin", "builder", "agent", "viewer"],
  "contact.write": ["owner", "admin", "builder", "agent"],

  // ADR-115: deals, pipelines and tasks. Every role that reads sees the whole pipeline, which is the
  // ADR's default for small teams; the store already takes a narrower viewer for when a workspace
  // setting can restrict `agent` to the deals they own.
  "crm.read": ["owner", "admin", "builder", "agent", "viewer"],
  "crm.write": ["owner", "admin", "builder", "agent"],
  "crm.override": ["owner", "admin"],
  "crm.configure": ["owner", "admin"],
  "task.read": ["owner", "admin", "builder", "agent", "viewer"],
  "task.write": ["owner", "admin", "builder", "agent"],
  "task.manage": ["owner", "admin"],

  // ADR-139: tickets. Giving one to someone else is `inbox.assign`, as it moves the conversation too.
  "ticket.read": ["owner", "admin", "builder", "agent", "viewer"],
  "ticket.write": ["owner", "admin", "builder", "agent"],
} as const satisfies Record<string, readonly WorkspaceRole[]>;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_NAMES = Object.keys(PERMISSIONS) as Permission[];

/** Whether `role` holds `permission`. */
export function can(role: WorkspaceRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly WorkspaceRole[]).includes(role);
}

/** Every permission a role holds, in matrix order. The Studio uses it to hide what a role cannot do. */
export function permissionsOf(role: WorkspaceRole): Permission[] {
  return PERMISSION_NAMES.filter((p) => can(role, p));
}

/**
 * ADR-136: the permissions that belong to one side of the workspace. The rest (the workspace, its
 * people, keys, billing and log) belong to neither, and stay with the role. A test fails when a new
 * permission is in no list, so nobody adds one without deciding which side it is on.
 */
export const SIDE_AREAS = {
  studio: ["bot", "connection", "integration", "conversation", "eval", "usage"],
  desk: ["inbox", "contact", "crm", "task", "ticket"],
  shared: ["workspace", "member", "api_key", "secret", "audit", "billing"],
} as const;

const areaOf = (permission: Permission) => permission.slice(0, permission.indexOf("."));
const isIn = (side: keyof typeof SIDE_AREAS, permission: Permission) =>
  (SIDE_AREAS[side] as readonly string[]).includes(areaOf(permission));

/** What a membership holds: its role, narrowed to the sides it may open. */
export interface Holder {
  role: WorkspaceRole;
  access: MemberAccess;
}

/** Whether a member holds `permission`. Routes ask this, never `can`, which knows the role only. */
export function holds(member: Holder, permission: Permission): boolean {
  if (!can(member.role, permission)) return false;
  // An owner is never narrowed, whatever the row says: someone must always be able to see everything.
  if (member.access === "all" || member.role === "owner") return true;
  return !isIn(member.access === "studio" ? "desk" : "studio", permission);
}

/** Every permission a member holds, in matrix order. */
export function permissionsHeld(member: Holder): Permission[] {
  return PERMISSION_NAMES.filter((p) => holds(member, p));
}

const covers = (mine: MemberAccess, theirs: MemberAccess) => mine === "all" || mine === theirs;

/**
 * Whether the actor may set a member's access to `to`. Nobody changes their own, an owner's stays
 * whole, and nobody opens a side they cannot open themselves.
 */
export function checkAccessChange(input: {
  actor: Holder;
  self: boolean;
  targetRole: WorkspaceRole;
  to: MemberAccess;
}): RoleChangeDenial | undefined {
  if (!can(input.actor.role, "member.update_role") || input.self) return "not_allowed";
  if (input.targetRole === "owner") return input.to === "all" ? undefined : "owner_only";
  if (input.actor.role !== "owner" && !covers(input.actor.access, input.to)) return "not_allowed";
  return undefined;
}

const rank = (role: WorkspaceRole) => WORKSPACE_ROLES.indexOf(role);

export type RoleChangeDenial = "not_allowed" | "owner_only" | "last_owner";

export interface RoleChange {
  actorRole: WorkspaceRole;
  /** The member's role before the change. */
  from: WorkspaceRole;
  to: WorkspaceRole;
  /** Owners in the workspace before the change. */
  ownerCount: number;
}

/**
 * Whether the actor may change a member from `from` to `to`. Only an owner may make someone an
 * owner or change an owner; the last owner can never stop being one, so a workspace always has
 * someone who can delete it or recover it.
 */
export function checkRoleChange(change: RoleChange): RoleChangeDenial | undefined {
  if (!can(change.actorRole, "member.update_role")) return "not_allowed";
  const touchesOwner = change.from === "owner" || change.to === "owner";
  if (touchesOwner && change.actorRole !== "owner") return "owner_only";
  if (change.from === "owner" && change.to !== "owner" && change.ownerCount <= 1) return "last_owner";
  // An admin may only hand out roles at or below their own.
  if (rank(change.to) < rank(change.actorRole)) return "owner_only";
  return undefined;
}

/** Whether the actor may remove a member with `targetRole`. Same owner rules as a role change. */
export function checkRemoval(input: {
  actorRole: WorkspaceRole;
  targetRole: WorkspaceRole;
  ownerCount: number;
}): RoleChangeDenial | undefined {
  if (!can(input.actorRole, "member.remove")) return "not_allowed";
  if (input.targetRole === "owner" && input.actorRole !== "owner") return "owner_only";
  if (input.targetRole === "owner" && input.ownerCount <= 1) return "last_owner";
  return undefined;
}

/** Whether the actor may invite someone with `role`: the same ceiling as a role change. */
export function checkInvite(
  actorRole: WorkspaceRole,
  role: WorkspaceRole,
  access: { mine: MemberAccess; theirs: MemberAccess } = { mine: "all", theirs: "all" },
): RoleChangeDenial | undefined {
  if (!can(actorRole, "member.invite")) return "not_allowed";
  if (role === "owner" && actorRole !== "owner") return "owner_only";
  if (rank(role) < rank(actorRole)) return "owner_only";
  if (role === "owner" && access.theirs !== "all") return "owner_only";
  if (actorRole !== "owner" && !covers(access.mine, access.theirs)) return "not_allowed";
  return undefined;
}

/** The matrix as a Markdown table, as it appears in `docs/security/rbac.md`. */
export function renderPermissionTable(): string {
  const header = `| Permission | ${WORKSPACE_ROLES.join(" | ")} |`;
  const rule = `|---|${WORKSPACE_ROLES.map(() => ":-:").join("|")}|`;
  const rows = PERMISSION_NAMES.map(
    (p) => `| \`${p}\` | ${WORKSPACE_ROLES.map((r) => (can(r, p) ? "✓" : "")).join(" | ")} |`,
  );
  return [header, rule, ...rows].join("\n");
}

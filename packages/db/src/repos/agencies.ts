import {
  AGENCY_ROLE_PERMISSIONS,
  type AgencyPermission,
  type AgencyRole,
  AppError,
  type ClientAccessRole,
  newId,
} from "@wakeel/contracts";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../client";
import { agencies, agencyMemberAccess, agencyMembers, agencyWorkspaces } from "../schema/agencies";
import { users, workspaces } from "../schema/platform";
import { rethrowUnique } from "./errors";
import { addMember, changeRole, findMembershipByUser, removeMember } from "./memberships";
import { createWorkspace } from "./workspaces";

/**
 * Agencies (ADR-085 §2.4). The agency tables are platform tables and decide only *who may be
 * provisioned* into a client workspace. Access itself is always a real `memberships` row inside the
 * client workspace, written through `withWorkspace`, so tenant data stays behind RLS exactly as for
 * any member. Revoking access removes that row.
 */

export interface Agency {
  id: string;
  name: string;
  homeWorkspaceId: string;
  ownerUserId: string;
  status: "active" | "suspended";
  createdAt: Date;
}

export interface AgencyMember {
  id: string;
  agencyId: string;
  userId: string;
  role: AgencyRole;
}

export interface AgencyContext {
  agency: Agency;
  member: AgencyMember;
  permissions: readonly AgencyPermission[];
}

const toAgency = (r: typeof agencies.$inferSelect): Agency => ({
  id: r.id,
  name: r.name,
  homeWorkspaceId: r.homeWorkspaceId,
  ownerUserId: r.ownerUserId,
  status: r.status as Agency["status"],
  createdAt: r.createdAt,
});

/** Creates an agency for a workspace and makes `ownerUserId` its owner, in one transaction. */
export async function createAgency(
  db: Database,
  input: { name: string; homeWorkspaceId: string; ownerUserId: string },
): Promise<Agency> {
  return db.platform.transaction(async (tx) => {
    const id = newId("agy");
    const [row] = await tx
      .insert(agencies)
      .values({ id, name: input.name, homeWorkspaceId: input.homeWorkspaceId, ownerUserId: input.ownerUserId })
      .returning()
      .catch(rethrowUnique({ agencies_home_workspace_id_key: "homeWorkspaceId" }));
    await tx.insert(agencyMembers).values({ id: newId("agm"), agencyId: id, userId: input.ownerUserId, role: "owner" });
    if (!row) throw new AppError("internal_error");
    return toAgency(row);
  });
}

/** The agencies a person belongs to, with their role. */
export async function agenciesForUser(db: Database, userId: string): Promise<AgencyContext[]> {
  const rows = await db.platform
    .select({ agency: agencies, member: agencyMembers })
    .from(agencyMembers)
    .innerJoin(agencies, eq(agencies.id, agencyMembers.agencyId))
    .where(eq(agencyMembers.userId, userId))
    .orderBy(asc(agencies.createdAt));
  return rows.map((r) => ({
    agency: toAgency(r.agency),
    member: {
      id: r.member.id,
      agencyId: r.member.agencyId,
      userId: r.member.userId,
      role: r.member.role as AgencyRole,
    },
    permissions: AGENCY_ROLE_PERMISSIONS[r.member.role as AgencyRole],
  }));
}

/**
 * The person's standing in one agency, or a refusal. Not a member: `not_found`, so an agency's
 * existence is not revealed. A member without the permission: `forbidden`.
 */
export async function requireAgency(
  db: Database,
  userId: string,
  agencyId: string,
  permission: AgencyPermission,
): Promise<AgencyContext> {
  const ctx = (await agenciesForUser(db, userId)).find((c) => c.agency.id === agencyId);
  if (!ctx) throw new AppError("not_found");
  if (!ctx.permissions.includes(permission)) throw new AppError("forbidden");
  return ctx;
}

export interface AgencyClient {
  workspaceId: string;
  clientName: string;
  slug: string;
  status: "active" | "suspended";
  createdAt: Date;
}

export async function listClients(db: Database, agencyId: string): Promise<AgencyClient[]> {
  const rows = await db.platform
    .select({ link: agencyWorkspaces, slug: workspaces.slug })
    .from(agencyWorkspaces)
    .innerJoin(workspaces, eq(workspaces.id, agencyWorkspaces.workspaceId))
    .where(eq(agencyWorkspaces.agencyId, agencyId))
    .orderBy(asc(agencyWorkspaces.createdAt));
  return rows.map((r) => ({
    workspaceId: r.link.workspaceId,
    clientName: r.link.clientName,
    slug: r.slug,
    status: r.link.status as AgencyClient["status"],
    createdAt: r.link.createdAt,
  }));
}

/** Client workspaces a member was given access to, with the provisioned role. */
export async function accessOf(db: Database, memberIds: readonly string[]) {
  if (!memberIds.length) return [];
  return db.platform.select().from(agencyMemberAccess).where(inArray(agencyMemberAccess.agencyMemberId, memberIds));
}

/** Provisions (or updates) a member's membership in a client workspace. */
async function provision(db: Database, workspaceId: string, userId: string, role: ClientAccessRole): Promise<void> {
  await db.withWorkspace(workspaceId, async (tx) => {
    const existing = await findMembershipByUser(tx, userId);
    if (!existing) await addMember(tx, { userId, role });
    // Never demote the workspace's owner (the agency owner created it).
    else if (existing.role !== "owner" && existing.role !== role) await changeRole(tx, existing.id, role);
  });
}

async function unprovision(db: Database, workspaceId: string, userId: string): Promise<void> {
  await db.withWorkspace(workspaceId, async (tx) => {
    const existing = await findMembershipByUser(tx, userId);
    if (existing && existing.role !== "owner") await removeMember(tx, existing.id);
  });
}

/**
 * Creates a client workspace owned by the agency's owner and links it to the agency. A workspace
 * belongs to at most one agency (the link's primary key).
 */
export async function createClient(
  db: Database,
  input: { agency: Agency; clientName: string; slug: string },
): Promise<AgencyClient> {
  const { workspace } = await createWorkspace(db, {
    name: input.clientName,
    slug: input.slug,
    ownerUserId: input.agency.ownerUserId,
  });
  const [row] = await db.platform
    .insert(agencyWorkspaces)
    .values({ workspaceId: workspace.id, agencyId: input.agency.id, clientName: input.clientName })
    .returning();
  if (!row) throw new AppError("internal_error");
  return {
    workspaceId: row.workspaceId,
    clientName: row.clientName,
    slug: workspace.slug,
    status: "active",
    createdAt: row.createdAt,
  };
}

async function clientOf(db: Database, agencyId: string, workspaceId: string) {
  const [link] = await db.platform
    .select()
    .from(agencyWorkspaces)
    .where(and(eq(agencyWorkspaces.agencyId, agencyId), eq(agencyWorkspaces.workspaceId, workspaceId)))
    .limit(1);
  if (!link) throw new AppError("not_found");
  return link;
}

async function memberOf(db: Database, agencyId: string, memberId: string) {
  const [m] = await db.platform
    .select()
    .from(agencyMembers)
    .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.id, memberId)))
    .limit(1);
  if (!m) throw new AppError("not_found");
  return m;
}

/** Gives an agency member access to one of the agency's clients, as a real workspace membership. */
export async function grantClientAccess(
  db: Database,
  input: { agencyId: string; memberId: string; workspaceId: string; role: ClientAccessRole },
): Promise<void> {
  await clientOf(db, input.agencyId, input.workspaceId);
  const member = await memberOf(db, input.agencyId, input.memberId);
  await db.platform
    .insert(agencyMemberAccess)
    .values({ agencyMemberId: member.id, workspaceId: input.workspaceId, role: input.role })
    .onConflictDoUpdate({
      target: [agencyMemberAccess.agencyMemberId, agencyMemberAccess.workspaceId],
      set: { role: input.role },
    });
  await provision(db, input.workspaceId, member.userId, input.role);
}

/** Takes the access away, and the provisioned membership with it. */
export async function revokeClientAccess(
  db: Database,
  input: { agencyId: string; memberId: string; workspaceId: string },
): Promise<void> {
  await clientOf(db, input.agencyId, input.workspaceId);
  const member = await memberOf(db, input.agencyId, input.memberId);
  await db.platform
    .delete(agencyMemberAccess)
    .where(
      and(eq(agencyMemberAccess.agencyMemberId, member.id), eq(agencyMemberAccess.workspaceId, input.workspaceId)),
    );
  await unprovision(db, input.workspaceId, member.userId);
}

/** Adds an existing user to the agency. They reach no client until access is granted. */
export async function addAgencyMember(
  db: Database,
  input: { agencyId: string; email: string; role: Exclude<AgencyRole, "owner"> },
): Promise<AgencyMember> {
  const [user] = await db.platform
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email.toLowerCase()))
    .limit(1);
  if (!user) throw new AppError("not_found");
  const id = newId("agm");
  await db.platform
    .insert(agencyMembers)
    .values({ id, agencyId: input.agencyId, userId: user.id, role: input.role })
    .catch(rethrowUnique({ agency_members_agency_id_user_id_key: "email" }));
  return { id, agencyId: input.agencyId, userId: user.id, role: input.role };
}

/** Removes a member from the agency and from every client workspace they were provisioned into. */
export async function removeAgencyMember(db: Database, input: { agencyId: string; memberId: string }): Promise<void> {
  const member = await memberOf(db, input.agencyId, input.memberId);
  if (member.role === "owner") throw new AppError("forbidden");
  const access = await accessOf(db, [member.id]);
  for (const a of access) await unprovision(db, a.workspaceId, member.userId);
  await db.platform.delete(agencyMembers).where(eq(agencyMembers.id, member.id));
}

export async function listAgencyMembers(db: Database, agencyId: string) {
  const rows = await db.platform
    .select({ member: agencyMembers, email: users.email, name: users.name })
    .from(agencyMembers)
    .innerJoin(users, eq(users.id, agencyMembers.userId))
    .where(eq(agencyMembers.agencyId, agencyId))
    .orderBy(asc(agencyMembers.createdAt));
  const access = await accessOf(
    db,
    rows.map((r) => r.member.id),
  );
  return rows.map((r) => ({
    id: r.member.id,
    userId: r.member.userId,
    email: r.email,
    name: r.name,
    role: r.member.role as AgencyRole,
    clients: access
      .filter((a) => a.agencyMemberId === r.member.id)
      .map((a) => ({ workspaceId: a.workspaceId, role: a.role as ClientAccessRole })),
  }));
}

export async function setClientStatus(
  db: Database,
  input: { agencyId: string; workspaceId: string; status: "active" | "suspended" },
): Promise<void> {
  await clientOf(db, input.agencyId, input.workspaceId);
  await db.platform
    .update(agencyWorkspaces)
    .set({ status: input.status })
    .where(eq(agencyWorkspaces.workspaceId, input.workspaceId));
}

/** The agency a workspace belongs to as a client, if any. */
export async function agencyOfClient(db: Database, workspaceId: string) {
  const [link] = await db.platform
    .select()
    .from(agencyWorkspaces)
    .where(eq(agencyWorkspaces.workspaceId, workspaceId))
    .limit(1);
  return link;
}

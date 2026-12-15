import { z } from "zod";
import { AgencyId, AgencyMemberId, WorkspaceId } from "./common";

/**
 * Agencies (ADR-085 §2.4): an organisation above workspaces that builds and runs agents for its
 * clients. Agency roles decide who may be *provisioned* into a client workspace; inside a client
 * workspace every person is an ordinary member with a workspace role, under the same RLS as anyone.
 */

export { AgencyId, AgencyMemberId };

export const AgencyRole = z.enum(["owner", "admin", "developer", "billing", "support"]);
export type AgencyRole = z.infer<typeof AgencyRole>;

export const AgencyPermission = z.enum([
  "agency.read",
  "agency.update",
  "members.manage",
  "clients.create",
  "clients.manage",
  "clients.open",
  "billing.manage",
]);
export type AgencyPermission = z.infer<typeof AgencyPermission>;

/** Default-deny: a permission is granted only by appearing in the role's list. */
export const AGENCY_ROLE_PERMISSIONS: Record<AgencyRole, readonly AgencyPermission[]> = {
  owner: [
    "agency.read",
    "agency.update",
    "members.manage",
    "clients.create",
    "clients.manage",
    "clients.open",
    "billing.manage",
  ],
  admin: ["agency.read", "members.manage", "clients.create", "clients.manage", "clients.open"],
  developer: ["agency.read", "clients.open"],
  billing: ["agency.read", "billing.manage"],
  support: ["agency.read", "clients.open"],
};

export function agencyCan(role: AgencyRole, permission: AgencyPermission): boolean {
  return AGENCY_ROLE_PERMISSIONS[role].includes(permission);
}

/** The workspace role an agency member gets when given access to a client. */
export const ClientAccessRole = z.enum(["admin", "builder", "viewer"]);
export type ClientAccessRole = z.infer<typeof ClientAccessRole>;

export const CreateAgencyRequest = z.strictObject({ name: z.string().trim().min(1).max(80) });
export const CreateClientRequest = z.strictObject({
  clientName: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "Use 3–40 lower-case letters, digits and hyphens"),
});
export const AddAgencyMemberRequest = z.strictObject({
  email: z.string().email(),
  role: AgencyRole.exclude(["owner"]),
});
export const GrantClientAccessRequest = z.strictObject({ memberId: AgencyMemberId, role: ClientAccessRole });
export const UpdateClientRequest = z.strictObject({ status: z.enum(["active", "suspended"]) });

export const AgencySummary = z.object({
  id: AgencyId,
  name: z.string(),
  homeWorkspaceId: WorkspaceId,
  status: z.enum(["active", "suspended"]),
  role: AgencyRole,
  permissions: z.array(AgencyPermission),
  createdAt: z.string(),
});
export type AgencySummary = z.infer<typeof AgencySummary>;

export const AgencyMemberSummary = z.object({
  id: AgencyMemberId,
  userId: z.string(),
  email: z.string(),
  name: z.string(),
  role: AgencyRole,
  clients: z.array(z.object({ workspaceId: WorkspaceId, role: ClientAccessRole })),
});

export const AgencyClientSummary = z.object({
  workspaceId: WorkspaceId,
  clientName: z.string(),
  slug: z.string(),
  status: z.enum(["active", "suspended"]),
  createdAt: z.string(),
  /** Whether the person asking may open it (has access, or manages clients). */
  canOpen: z.boolean(),
});
export type AgencyClientSummary = z.infer<typeof AgencyClientSummary>;

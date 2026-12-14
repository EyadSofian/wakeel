import { z } from "zod";
import { ADMIN_PERMISSIONS, AdminPermissionSchema, AdminRoleRecord } from "./admin";
import {
  AdminAuditEntryId,
  EntitlementGrantId,
  PlatformAdminId,
  SubscriptionId,
  TrialId,
  UserId,
  WorkspaceId,
} from "./common";
import { Subscription } from "./subscriptions";

/**
 * The Back Office API's shapes (ADR-078, ADR-098): path parameters, and what each `/v1/admin/*`
 * read answers.
 *
 * The api parses every response with these before sending it, so a repository that starts
 * returning a column it should not (a token, a password hash) is dropped at the boundary rather
 * than shipped, and the Back Office infers its types from the same schemas instead of keeping a
 * hand-written copy. Dates are `z.coerce.date()`: a `Date` on the server, an ISO string on the wire,
 * a `Date` again once the Back Office parses it.
 */

// Path parameters -------------------------------------------------------------------------------

export const WorkspaceParams = z.object({ workspaceId: WorkspaceId });
export const UserParams = z.object({ userId: UserId });
export const GrantParams = z.object({ workspaceId: WorkspaceId, grantId: EntitlementGrantId });
export const SubscriptionParams = z.object({ subscriptionId: SubscriptionId });

// Who is asking ---------------------------------------------------------------------------------

/** What this administrator may do: for the interface to decide what to render, never the authority. */
export const AdminMe = z.object({
  userId: UserId,
  roleKey: z.string().nullable(),
  roleName: z.string().nullable(),
  permissions: z.array(AdminPermissionSchema),
  /** Sent so the catalogue is in one place; the interface must not infer it from the role. */
  allPermissions: z.array(AdminPermissionSchema).default([...ADMIN_PERMISSIONS]),
});
export type AdminMe = z.infer<typeof AdminMe>;

/** ADR-103 §5: the code from the administrator's authenticator, to confirm a destructive action. */
export const StepUpRequest = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the six-digit code from your authenticator app"),
});
export type StepUpRequest = z.infer<typeof StepUpRequest>;

// Overview --------------------------------------------------------------------------------------

export const PlatformOverview = z.object({
  users: z.number().int().min(0),
  verifiedUsers: z.number().int().min(0),
  workspaces: z.number().int().min(0),
  activeTrials: z.number().int().min(0),
  /** ADR-106: live subscriptions paid through Polar. */
  paidSubscriptions: z.number().int().min(0).default(0),
  admins: z.number().int().min(0),
});
export type PlatformOverview = z.infer<typeof PlatformOverview>;

export const PlatformActivity = z.object({
  /** The last days, oldest first, `YYYY-MM-DD` in UTC. */
  days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  signups: z.array(z.number().int().min(0)),
  workspaces: z.array(z.number().int().min(0)),
  plans: z.array(z.object({ planKey: z.string(), workspaces: z.number().int().min(0) })),
});
export type PlatformActivity = z.infer<typeof PlatformActivity>;

// Users and workspaces --------------------------------------------------------------------------

/** One row of the Users list: account facts only, never password, token or two-factor material. */
export const PlatformUser = z.object({
  id: UserId,
  email: z.string(),
  name: z.string(),
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
  createdAt: z.coerce.date(),
  workspaceCount: z.number().int().min(0),
  suspended: z.boolean(),
  lastSignInAt: z.coerce.date().nullable(),
});
export type PlatformUser = z.infer<typeof PlatformUser>;

export const PlatformUserList = z.object({ users: z.array(PlatformUser), hasMore: z.boolean() });
export type PlatformUserList = z.infer<typeof PlatformUserList>;

export const TrialStatusSchema = z.enum(["active", "expired", "terminated", "converted"]);

export const PlatformWorkspace = z.object({
  id: WorkspaceId,
  name: z.string(),
  slug: z.string(),
  plan: z.string(),
  createdAt: z.coerce.date(),
  memberCount: z.number().int().min(0),
  /** Decided from the clock, not from the cached status column. */
  trialStatus: z.enum(["active", "expired"]).nullable(),
  trialEndsAt: z.coerce.date().nullable(),
});
export type PlatformWorkspace = z.infer<typeof PlatformWorkspace>;

export const PlatformWorkspaceList = z.object({ workspaces: z.array(PlatformWorkspace), hasMore: z.boolean() });
export type PlatformWorkspaceList = z.infer<typeof PlatformWorkspaceList>;

/** A list search as the api accepts it. */
export const PlatformListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  after: z.string().max(64).optional(),
});

// One workspace's commercial state --------------------------------------------------------------

export const AdminTrial = z.object({
  id: TrialId,
  workspaceId: WorkspaceId,
  planKey: z.string(),
  planVersion: z.number().int().min(1).optional(),
  status: TrialStatusSchema,
  startedAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  originalEndsAt: z.coerce.date(),
  extendedSeconds: z.number().int().min(0),
  extensionCount: z.number().int().min(0),
});
export type AdminTrial = z.infer<typeof AdminTrial>;

export const AdminEntitlement = z.object({
  planKey: z.string(),
  planVersion: z.number().int().min(1).optional(),
  source: z.enum(["grant", "subscription", "trial", "plan", "none"]),
  /** Set only when a live trial is what is entitling; the repository leaves it undefined otherwise. */
  trialEndsAt: z.coerce.date().nullable().default(null),
});
export type AdminEntitlement = z.infer<typeof AdminEntitlement>;

/** A non-payment entitlement grant, as the workspace's grant history shows it. */
export const AdminEntitlementGrant = z.object({
  id: EntitlementGrantId,
  workspaceId: WorkspaceId,
  planKey: z.string(),
  planVersion: z.number().int().min(1),
  reason: z.string(),
  grantedBy: z.string().nullable(),
  grantedAt: z.coerce.date(),
  expiresAt: z.coerce.date().nullable(),
  revokedAt: z.coerce.date().nullable(),
});
export type AdminEntitlementGrant = z.infer<typeof AdminEntitlementGrant>;

export const AdminWorkspaceState = z.object({
  entitlement: AdminEntitlement,
  trial: AdminTrial.nullable(),
  grants: z.array(AdminEntitlementGrant),
  /** ADR-098 §4: the live subscription, or null. */
  subscription: Subscription.nullable(),
});
export type AdminWorkspaceState = z.infer<typeof AdminWorkspaceState>;

/** What a create answers when the new row is not worth sending back whole. */
export const AdminCreated = z.object({ id: z.string() });
export type AdminCreated = z.infer<typeof AdminCreated>;

// Administrators --------------------------------------------------------------------------------

export const AdminGrantRow = z.object({
  id: PlatformAdminId,
  userId: UserId,
  email: z.string(),
  name: z.string(),
  roleKey: z.string(),
  roleName: z.string(),
  twoFactorEnabled: z.boolean(),
  grantedAt: z.coerce.date(),
  revokedAt: z.coerce.date().nullable(),
  note: z.string(),
});
export type AdminGrantRow = z.infer<typeof AdminGrantRow>;

export const AdminList = z.object({ admins: z.array(AdminGrantRow), roles: z.array(AdminRoleRecord) });
export type AdminList = z.infer<typeof AdminList>;

export const AdminListQuery = z.object({ includeRevoked: z.enum(["true", "false"]).optional() });

// Audit -----------------------------------------------------------------------------------------

/** One administrative mutation. `before` and `after` were redacted by the writer. */
export const AdminAuditEntry = z.object({
  id: AdminAuditEntryId,
  actorUserId: UserId,
  /** Who acted, so the log reads as people and not ids. Both come from the account, not the entry. */
  actorName: z.string(),
  actorEmail: z.string(),
  permission: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  targetWorkspaceId: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  requestId: z.string().nullable(),
  /** A keyed hash of the caller's address (ADR-103), for correlating entries; never the address. */
  ipHash: z.string().nullable(),
  createdAt: z.coerce.date(),
});
export type AdminAuditEntry = z.infer<typeof AdminAuditEntry>;

export const AdminAuditPage = z.object({ entries: z.array(AdminAuditEntry), hasMore: z.boolean() });
export type AdminAuditPage = z.infer<typeof AdminAuditPage>;

/**
 * What the audit list accepts (ADR-103 §7). `cursor` is the id of the last entry on the previous
 * page: the list is ordered by time and then id, and the cursor resumes after that exact entry, so a
 * page boundary inside a tie loses and repeats nothing. `from` is inclusive and `to` exclusive.
 */
export const AdminAuditQuery = z.object({
  actorUserId: UserId.optional(),
  targetWorkspaceId: WorkspaceId.optional(),
  action: z
    .string()
    .regex(/^[a-z][a-z0-9_.]{0,99}$/, "An action is lower-case letters, digits, dots and underscores")
    .optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  cursor: AdminAuditEntryId.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type AdminAuditQuery = z.infer<typeof AdminAuditQuery>;

/** The values the audit filters can take, from what the log actually holds. */
export const AdminAuditFacets = z.object({
  actions: z.array(z.string()),
  actors: z.array(z.object({ id: UserId, name: z.string(), email: z.string() })),
});
export type AdminAuditFacets = z.infer<typeof AdminAuditFacets>;

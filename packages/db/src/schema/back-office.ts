import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Drizzle mirrors of migration 0025 (ADR-078). The SQL file is the source of truth; these
 * definitions only type queries. A test compares the column lists with the database.
 *
 * `admin_roles`, `platform_admins`, `admin_audit_log`, `trial_grants`, `platform_settings`, `plans`
 * and `plan_prices` are **platform** tables: no `workspace_id`, no RLS. `trials` and
 * `entitlement_grants` are **tenant** tables with forced RLS and the standard policy, so every
 * query against them goes through `withWorkspace` like any other tenant table.
 */

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () => at("updated_at").notNull().defaultNow();

// Platform administration ------------------------------------------------------------------------

export const adminRoles = pgTable("admin_roles", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  permissions: jsonb("permissions").notNull().default(sql`'[]'::jsonb`),
  isBuiltin: boolean("is_builtin").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const platformAdmins = pgTable(
  "platform_admins",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    roleId: text("role_id").notNull(),
    grantedBy: text("granted_by"),
    grantedAt: at("granted_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    revokedBy: text("revoked_by"),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("platform_admins_role_idx").on(t.roleId)],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    permission: text("permission").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    /** Which workspace the action was *about*; not the tenant that owns the row (see 0025). */
    targetWorkspaceId: text("target_workspace_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    requestId: text("request_id"),
    ipHash: text("ip_hash"),
    createdAt: createdAt(),
  },
  (t) => [index("admin_audit_log_target_idx").on(t.targetType, t.targetId)],
);

export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: updatedAt(),
  createdAt: createdAt(),
});

// The plan catalogue -----------------------------------------------------------------------------

export const plans = pgTable(
  "plans",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    version: integer("version").notNull(),
    status: text("status").notNull().default("draft"),
    name: text("name").notNull(),
    nameAr: text("name_ar"),
    description: text("description").notNull().default(""),
    descriptionAr: text("description_ar"),
    revision: integer("revision").notNull().default(1),
    capabilities: jsonb("capabilities").notNull().default(sql`'{}'::jsonb`),
    limits: jsonb("limits").notNull().default(sql`'{}'::jsonb`),
    isPublic: boolean("is_public").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    publishedAt: at("published_at"),
    publishedBy: text("published_by"),
    retiredAt: at("retired_at"),
    retiredBy: text("retired_by"),
    retiredReason: text("retired_reason"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("plans_key_version_key").on(t.key, t.version), index("plans_status_idx").on(t.status, t.sortOrder)],
);

export const planPrices = pgTable(
  "plan_prices",
  {
    id: text("id").primaryKey(),
    planId: text("plan_id").notNull(),
    interval: text("interval").notNull(),
    amountCents: integer("amount_cents"),
    currency: text("currency").notNull().default("USD"),
    isContactSales: boolean("is_contact_sales").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("plan_prices_plan_id_interval_key").on(t.planId, t.interval)],
);

// Trials ----------------------------------------------------------------------------------------

/** Tenant table: forced RLS and the standard policy, so reads go through `withWorkspace`. */
export const trials = pgTable(
  "trials",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    planKey: text("plan_key").notNull(),
    /** ADR-098: the version the trial started on; null for trials older than migration 0034. */
    planVersion: integer("plan_version"),
    status: text("status").notNull().default("active"),
    startedAt: at("started_at").notNull().defaultNow(),
    endsAt: at("ends_at").notNull(),
    originalEndsAt: at("original_ends_at").notNull(),
    extendedSeconds: integer("extended_seconds").notNull().default(0),
    extensionCount: integer("extension_count").notNull().default(0),
    terminatedAt: at("terminated_at"),
    terminatedBy: text("terminated_by"),
    terminatedReason: text("terminated_reason"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("trials_active_workspace_idx").on(t.workspaceId).where(sql`status = 'active'`)],
);

/**
 * Who has already had a trial. A platform ledger, because it has to outlive the workspace: the
 * point is that deleting the workspace and starting again does not clear it. The subject is a hash.
 */
export const trialGrants = pgTable("trial_grants", {
  subjectHash: text("subject_hash").primaryKey(),
  subjectKind: text("subject_kind").notNull(),
  firstGrantedAt: at("first_granted_at").notNull().defaultNow(),
  lastGrantedAt: at("last_granted_at").notNull().defaultNow(),
  grantCount: integer("grant_count").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Entitlement grants ----------------------------------------------------------------------------

/** Tenant table. Paid capability given without a payment; never a payment record (ADR-078 §7). */
export const entitlementGrants = pgTable(
  "entitlement_grants",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    planKey: text("plan_key").notNull(),
    planVersion: integer("plan_version").notNull(),
    reason: text("reason").notNull(),
    grantedBy: text("granted_by"),
    grantedAt: at("granted_at").notNull().defaultNow(),
    expiresAt: at("expires_at"),
    revokedAt: at("revoked_at"),
    revokedBy: text("revoked_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("entitlement_grants_live_idx").on(t.workspaceId, t.planKey)],
);

/** Every table in migration 0025, for the test that compares these mirrors with the database. */
export const backOfficeTables = {
  adminRoles,
  platformAdmins,
  adminAuditLog,
  platformSettings,
  plans,
  planPrices,
  trials,
  trialGrants,
  entitlementGrants,
} as const;

// Quotas (ADR-085 §2.3) ----------------------------------------------------------------------------

/** Tenant table: one row per accepted live message, keyed by its inbound event. */
export const quotaTurns = pgTable(
  "quota_turns",
  {
    workspaceId: text("workspace_id").notNull(),
    period: text("period").notNull(),
    eventId: text("event_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.eventId] })],
);

// Subscriptions (migration 0035, ADR-098 §4) -------------------------------------------------------

/**
 * Platform table: the owner is (owner_kind, owner_id), never a `workspace_id` under RLS. Read by the
 * admin routes, by a member's own workspace after `requireMember`, and by admission for the turn's
 * own workspace.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    ownerKind: text("owner_kind").notNull().default("workspace"),
    ownerId: text("owner_id").notNull(),
    planKey: text("plan_key").notNull(),
    planVersion: integer("plan_version").notNull(),
    interval: text("interval").notNull(),
    status: text("status").notNull().default("active"),
    currentPeriodStart: at("current_period_start").notNull(),
    currentPeriodEnd: at("current_period_end").notNull(),
    suspendedAt: at("suspended_at"),
    suspendedBy: text("suspended_by"),
    suspendedReason: text("suspended_reason"),
    cancelledAt: at("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelledReason: text("cancelled_reason"),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** ADR-106: null for an administrator's subscription; `polar` for one Polar's webhook writes. */
    provider: text("provider"),
    providerSubscriptionId: text("provider_subscription_id"),
    /** The newest provider state applied; an older or equal event changes nothing. */
    providerModifiedAt: at("provider_modified_at"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** ADR-106 (migration 0040): the provider's customer, for a buyer who paid before signing up. */
    providerCustomerId: text("provider_customer_id"),
  },
  (t) => [index("subscriptions_owner_idx").on(t.ownerKind, t.ownerId, t.createdAt)],
);

// Checkout intents (migration 0040, ADR-077 §6, ADR-106) -----------------------------------------

/**
 * Platform table: a checkout opened from the pricing page before sign-up. The secret is stored only
 * as a hash. Read and written only by the billing routes.
 */
export const checkoutIntents = pgTable("checkout_intents", {
  id: text("id").primaryKey(),
  secretHash: text("secret_hash").notNull(),
  planKey: text("plan_key").notNull(),
  planVersion: integer("plan_version").notNull(),
  interval: text("interval").notNull(),
  planPriceId: text("plan_price_id").notNull(),
  createdAt: createdAt(),
  expiresAt: at("expires_at").notNull(),
  providerSubscriptionId: text("provider_subscription_id"),
  providerCustomerId: text("provider_customer_id"),
  providerModifiedAt: at("provider_modified_at"),
  subscriptionPayload: jsonb("subscription_payload"),
  paidAt: at("paid_at"),
  claimedAt: at("claimed_at"),
  claimedBy: text("claimed_by"),
  workspaceId: text("claimed_workspace_id"),
});

// Billing events (migration 0039, ADR-106) ---------------------------------------------------------

/**
 * Platform table: every webhook the payment provider delivered, keyed by its delivery id. Read and
 * written only by the webhook route. `payload` holds an email address: never log or return it.
 */
export const billingEvents = pgTable("billing_events", {
  webhookId: text("webhook_id").primaryKey(),
  provider: text("provider").notNull(),
  eventType: text("event_type").notNull(),
  eventAt: at("event_at").notNull(),
  receivedAt: at("received_at").notNull().defaultNow(),
  payload: jsonb("payload").notNull(),
  processedAt: at("processed_at"),
  errorCode: text("error_code"),
});

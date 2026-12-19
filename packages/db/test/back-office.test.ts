import { adminDecision, BUILTIN_SUPERADMIN_KEY, DEFAULT_TRIAL_SECONDS, newId } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  activateTrial,
  appendAdminAudit,
  bootstrapSuperadmin,
  checkTrialEligibility,
  createDatabase,
  createWorkspace,
  type Database,
  extendTrial,
  getTrial,
  grantAdmin,
  grantEntitlement,
  listAdminAudit,
  listAdmins,
  listWorkspaceIdsForSweep,
  loadAdminContext,
  loadEntitlement,
  revokeAdmin,
  revokeEntitlement,
  sql,
  sweepExpiredTrials,
  terminateTrial,
  trialSubjectHash,
} from "../src/index";
import { databaseNow } from "../src/testing/index";

const urls = inject("db");
let db: Database;

/** A verified user, because an administrator must have a confirmed address. */
async function user(verified = true) {
  const id = newId("usr");
  const email = `${id}@example.test`;
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${id}, ${email}, 'Back Office', ${verified})`,
  );
  return { id, email };
}

async function tenant() {
  const owner = await user();
  const { workspace } = await createWorkspace(db, {
    name: "Back Office",
    slug: `bo-${owner.id.slice(-12)}`,
    ownerUserId: owner.id,
  });
  return { ws: workspace.id, owner };
}

const enableTwoFactor = (userId: string) =>
  db.platform.execute(sql`update users set two_factor_enabled = true where id = ${userId}`);

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 6 });
});

afterAll(async () => {
  await db?.close();
});

describe("tenant isolation: trials", () => {
  test("a trial is invisible to the other workspace, both directions", async () => {
    const a = await tenant();
    const b = await tenant();

    await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );

    const seenByA = await db.withWorkspace(a.ws, (tx) => getTrial(tx));
    const seenByB = await db.withWorkspace(b.ws, (tx) => getTrial(tx));
    expect(seenByA?.workspaceId).toBe(a.ws);
    expect(seenByB).toBeUndefined();

    await db.withWorkspace(b.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: b.owner.id,
        subjects: [{ kind: "user", subject: b.owner.id }],
      }),
    );
    const nowA = await db.withWorkspace(a.ws, (tx) => getTrial(tx));
    const nowB = await db.withWorkspace(b.ws, (tx) => getTrial(tx));
    expect(nowA?.workspaceId).toBe(a.ws);
    expect(nowB?.workspaceId).toBe(b.ws);
    expect(nowA?.id).not.toBe(nowB?.id);
  });

  test("a trial cannot be written into another workspace", async () => {
    const a = await tenant();
    const b = await tenant();
    const ends = new Date(Date.now() + 3600_000);
    await expect(
      db.withWorkspace(a.ws, (tx) =>
        tx.execute(sql`insert into trials (id, workspace_id, plan_key, ends_at, original_ends_at)
          values (${newId("trl")}, ${b.ws}, 'standard', ${ends}, ${ends})`),
      ),
    ).rejects.toThrow();
  });
});

describe("tenant isolation: entitlement grants", () => {
  test("a grant is invisible to the other workspace, both directions", async () => {
    const a = await tenant();
    const b = await tenant();

    await db.withWorkspace(a.ws, (tx) =>
      grantEntitlement(tx, {
        planKey: "enterprise",
        planVersion: 1,
        reason: "Pilot agreed with the customer.",
        grantedBy: a.owner.id,
      }),
    );

    // The grant was stamped by the database's clock, so that clock says whether it is live.
    const now = await databaseNow(urls);
    const forA = await db.withWorkspace(a.ws, (tx) => loadEntitlement(tx, now));
    const forB = await db.withWorkspace(b.ws, (tx) => loadEntitlement(tx, now));
    expect(forA.planKey).toBe("enterprise");
    expect(forA.source).toBe("grant");
    expect(forB.planKey).toBe("free");
  });

  test("a grant cannot be written into another workspace", async () => {
    const a = await tenant();
    const b = await tenant();
    await expect(
      db.withWorkspace(a.ws, (tx) =>
        tx.execute(sql`insert into entitlement_grants (id, workspace_id, plan_key, plan_version, reason)
          values (${newId("egr")}, ${b.ws}, 'enterprise', 1, 'Smuggled across tenants.')`),
      ),
    ).rejects.toThrow();
  });
});

describe("the trial engine", () => {
  test("a new trial runs for 48 hours by default, timed by the database", async () => {
    const a = await tenant();
    const trial = await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );
    const seconds = Math.round((trial.endsAt.getTime() - trial.startedAt.getTime()) / 1000);
    expect(seconds).toBe(DEFAULT_TRIAL_SECONDS);
    expect(trial.originalEndsAt.getTime()).toBe(trial.endsAt.getTime());
  });

  /*
   * The race the brief names. Two activations at once must produce one trial, not two: the row lock
   * serialises them and the unique partial index is the backstop if it ever does not.
   */
  test("two simultaneous activations produce one trial and one refusal", async () => {
    const a = await tenant();
    const attempt = () =>
      db.withWorkspace(a.ws, (tx) =>
        activateTrial(tx, {
          planKey: "standard",
          createdBy: a.owner.id,
          subjects: [{ kind: "user", subject: a.owner.id }],
        }),
      );

    const results = await Promise.allSettled([attempt(), attempt()]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const { rows } = await db.withWorkspace(a.ws, (tx) =>
      tx.execute(sql`select count(*)::int as n from trials where status = 'active'`),
    );
    expect((rows as { n: number }[])[0]?.n).toBe(1);
  });

  test("a second trial for the same workspace is refused while one is active", async () => {
    const a = await tenant();
    const activate = () =>
      db.withWorkspace(a.ws, (tx) =>
        activateTrial(tx, {
          planKey: "standard",
          createdBy: a.owner.id,
          subjects: [{ kind: "user", subject: a.owner.id }],
        }),
      );
    await activate();
    await expect(activate()).rejects.toMatchObject({ code: "trial_already_active" });
  });

  /*
   * Repeat abuse: the ledger is keyed by a hash and lives in a platform table, so it survives the
   * workspace being deleted and the person coming back with a new one.
   */
  test("the ledger remembers a subject after its workspace is gone", async () => {
    const a = await tenant();
    await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [
          { kind: "user", subject: a.owner.id },
          { kind: "email", subject: a.owner.email },
        ],
      }),
    );

    await db.platform.execute(sql`delete from workspaces where id = ${a.ws}`);

    const byUser = await checkTrialEligibility(db.platform, [{ kind: "user", subject: a.owner.id }]);
    const byEmail = await checkTrialEligibility(db.platform, [{ kind: "email", subject: a.owner.email }]);
    expect(byUser.eligible).toBe(false);
    expect(byEmail.eligible).toBe(false);
  });

  test("an address is matched whatever its case or surrounding space", async () => {
    expect(trialSubjectHash("email", "  Foo@X.test ")).toBe(trialSubjectHash("email", "foo@x.test"));
  });

  test("a subject that has never had a trial is eligible", async () => {
    const fresh = await checkTrialEligibility(db.platform, [{ kind: "email", subject: `${newId("usr")}@x.test` }]);
    expect(fresh.eligible).toBe(true);
  });

  test("an extension moves the end and is recorded as an extension", async () => {
    const a = await tenant();
    const trial = await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );
    const extended = await db.withWorkspace(a.ws, (tx) => extendTrial(tx, trial.id, 24 * 3600));
    expect(extended.endsAt.getTime()).toBe(trial.endsAt.getTime() + 24 * 3600 * 1000);
    expect(extended.originalEndsAt.getTime()).toBe(trial.originalEndsAt.getTime());
    expect(extended.extensionCount).toBe(1);
    expect(extended.extendedSeconds).toBe(24 * 3600);
  });

  test("an extension beyond the cap is refused", async () => {
    const a = await tenant();
    const trial = await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );
    await expect(db.withWorkspace(a.ws, (tx) => extendTrial(tx, trial.id, 365 * 24 * 3600))).rejects.toMatchObject({
      code: "trial_extension_refused",
    });
  });

  test("terminating ends capability and keeps the workspace and its membership", async () => {
    const a = await tenant();
    const trial = await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );
    await db.withWorkspace(a.ws, (tx) =>
      terminateTrial(tx, trial.id, { by: a.owner.id, reason: "Customer asked to stop." }),
    );

    const after = await db.withWorkspace(a.ws, (tx) => loadEntitlement(tx, new Date()));
    expect(after.planKey).toBe("free");

    const { rows } = await db.withWorkspace(a.ws, (tx) => tx.execute(sql`select count(*)::int as n from memberships`));
    expect((rows as { n: number }[])[0]?.n).toBe(1);
  });

  /*
   * The important property: access stops at ends_at whether or not the janitor has run. If this
   * ever failed, a stalled worker would be handing out free time.
   */
  test("entitlement stops at the deadline even before the sweep marks it expired", async () => {
    const a = await tenant();
    const trial = await db.withWorkspace(a.ws, (tx) =>
      activateTrial(tx, {
        planKey: "standard",
        createdBy: a.owner.id,
        subjects: [{ kind: "user", subject: a.owner.id }],
      }),
    );

    const afterEnd = new Date(trial.endsAt.getTime() + 1000);
    const entitlement = await db.withWorkspace(a.ws, (tx) => loadEntitlement(tx, afterEnd));
    expect(entitlement.planKey).toBe("free");

    const stillActive = await db.withWorkspace(a.ws, (tx) => getTrial(tx, "active"));
    expect(stillActive?.id).toBe(trial.id);

    const sweptCount = await db.withWorkspace(a.ws, (tx) => sweepExpiredTrials(tx, afterEnd));
    expect(sweptCount).toBe(1);
    const swept = await db.withWorkspace(a.ws, (tx) => getTrial(tx));
    expect(swept?.status).toBe("expired");
  });

  /*
   * The sweep is per workspace because trials are tenant rows under forced RLS. A sweep run for one
   * workspace must leave another workspace's finished trial alone - which is also why the janitor
   * has to page every workspace rather than issue one update.
   */
  test("sweeping one workspace does not expire another workspace trial", async () => {
    const a = await tenant();
    const b = await tenant();
    const mk = (t: { ws: string; owner: { id: string } }) =>
      db.withWorkspace(t.ws, (tx) =>
        activateTrial(tx, {
          planKey: "standard",
          createdBy: t.owner.id,
          subjects: [{ kind: "user", subject: t.owner.id }],
        }),
      );
    const trialA = await mk(a);
    await mk(b);

    const afterEnd = new Date(trialA.endsAt.getTime() + 1000);
    expect(await db.withWorkspace(a.ws, (tx) => sweepExpiredTrials(tx, afterEnd))).toBe(1);

    expect((await db.withWorkspace(a.ws, (tx) => getTrial(tx)))?.status).toBe("expired");
    expect((await db.withWorkspace(b.ws, (tx) => getTrial(tx)))?.status).toBe("active");
  });

  test("the janitor can page workspace ids without a tenant scope", async () => {
    const a = await tenant();
    const ids = await listWorkspaceIdsForSweep(db.platform, { limit: 2000 });
    expect(ids).toContain(a.ws);
    expect(await listWorkspaceIdsForSweep(db.platform, { limit: 1 })).toHaveLength(1);
  });

  test("a revoked grant stops entitling", async () => {
    const a = await tenant();
    const grantId = await db.withWorkspace(a.ws, (tx) =>
      grantEntitlement(tx, {
        planKey: "enterprise",
        planVersion: 1,
        reason: "Goodwill while we fix the import.",
        grantedBy: a.owner.id,
      }),
    );
    const granted = await databaseNow(urls);
    expect((await db.withWorkspace(a.ws, (tx) => loadEntitlement(tx, granted))).planKey).toBe("enterprise");

    expect(await db.withWorkspace(a.ws, (tx) => revokeEntitlement(tx, grantId, a.owner.id))).toBe(true);
    const revoked = await databaseNow(urls);
    expect((await db.withWorkspace(a.ws, (tx) => loadEntitlement(tx, revoked))).planKey).toBe("free");
  });

  test("a grant with no reason is refused by the database", async () => {
    const a = await tenant();
    await expect(
      db.withWorkspace(a.ws, (tx) =>
        grantEntitlement(tx, { planKey: "enterprise", planVersion: 1, reason: "", grantedBy: a.owner.id }),
      ),
    ).rejects.toThrow();
  });
});

describe("platform administration", () => {
  test("a customer with no grant is refused every permission", async () => {
    const customer = await user();
    await enableTwoFactor(customer.id);
    const ctx = await loadAdminContext(db.platform, customer.id);
    expect(ctx.role).toBeUndefined();
    expect(adminDecision(ctx, "users.read")).toEqual({ allowed: false, code: "admin_forbidden" });
  });

  test("an administrator without two-factor is told to enrol and nothing more", async () => {
    const admin = await user();
    await grantAdmin(db.platform, { userId: admin.id, roleKey: "support", grantedBy: admin.id });
    const ctx = await loadAdminContext(db.platform, admin.id);
    expect(adminDecision(ctx, "trials.extend")).toEqual({ allowed: false, code: "admin_mfa_required" });
  });

  test("a support administrator may extend a trial but not publish a plan", async () => {
    const admin = await user();
    await enableTwoFactor(admin.id);
    await grantAdmin(db.platform, { userId: admin.id, roleKey: "support", grantedBy: admin.id });
    const ctx = await loadAdminContext(db.platform, admin.id);
    expect(adminDecision(ctx, "trials.extend").allowed).toBe(true);
    expect(adminDecision(ctx, "plans.publish").allowed).toBe(false);
    expect(adminDecision(ctx, "admins.write").allowed).toBe(false);
  });

  test("revoking access refuses everything, and the row is kept for the trail", async () => {
    const admin = await user();
    await enableTwoFactor(admin.id);
    await grantAdmin(db.platform, { userId: admin.id, roleKey: "billing", grantedBy: admin.id });
    expect(adminDecision(await loadAdminContext(db.platform, admin.id), "plans.write").allowed).toBe(true);

    expect(await revokeAdmin(db.platform, admin.id, admin.id)).toBe(true);
    const after = await loadAdminContext(db.platform, admin.id);
    expect(after.revoked).toBe(true);
    expect(adminDecision(after, "plans.write").allowed).toBe(false);

    const withRevoked = await listAdmins(db.platform, { includeRevoked: true });
    expect(withRevoked.some((a) => a.userId === admin.id)).toBe(true);
    const liveOnly = await listAdmins(db.platform);
    expect(liveOnly.some((a) => a.userId === admin.id)).toBe(false);
  });

  test("an unverified address cannot be made an administrator", async () => {
    const unverified = await user(false);
    await expect(
      grantAdmin(db.platform, { userId: unverified.id, roleKey: "support", grantedBy: unverified.id }),
    ).rejects.toMatchObject({ code: "email_not_verified" });
  });

  test("changing a role revokes the old grant rather than mutating it", async () => {
    const admin = await user();
    await enableTwoFactor(admin.id);
    await grantAdmin(db.platform, { userId: admin.id, roleKey: "support", grantedBy: admin.id });
    await grantAdmin(db.platform, { userId: admin.id, roleKey: "billing", grantedBy: admin.id });

    const ctx = await loadAdminContext(db.platform, admin.id);
    expect(ctx.role?.key).toBe("billing");
    expect(ctx.revoked).toBe(false);

    const all = await listAdmins(db.platform, { includeRevoked: true });
    const mine = all.filter((a) => a.userId === admin.id);
    expect(mine).toHaveLength(2);
    expect(mine.filter((m) => m.revokedAt === null)).toHaveLength(1);
  });

  test("the bootstrap grant is idempotent and needs a verified address", async () => {
    const pending = await user(false);
    expect(await bootstrapSuperadmin(db.platform, pending.email)).toBe("no-verified-user");

    await db.platform.execute(sql`update users set email_verified = true where id = ${pending.id}`);
    expect(await bootstrapSuperadmin(db.platform, pending.email)).toBe("granted");
    expect(await bootstrapSuperadmin(db.platform, pending.email)).toBe("already");

    await enableTwoFactor(pending.id);
    const ctx = await loadAdminContext(db.platform, pending.id);
    expect(ctx.role?.key).toBe(BUILTIN_SUPERADMIN_KEY);
    expect(adminDecision(ctx, "settings.write").allowed).toBe(true);
  });

  test("every administrative action is recorded with the permission it used", async () => {
    const admin = await user();
    const a = await tenant();
    await appendAdminAudit(db.platform, {
      actorUserId: admin.id,
      permission: "trials.extend",
      action: "trial.extend",
      targetType: "trial",
      targetId: newId("trl"),
      targetWorkspaceId: a.ws,
      before: { endsAt: "2026-12-12T00:00:00.000Z" },
      after: { endsAt: "2026-12-13T00:00:00.000Z" },
      requestId: "req_test",
    });

    const { entries } = await listAdminAudit(db.platform, { actorUserId: admin.id });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.permission).toBe("trials.extend");
    expect(entries[0]?.targetWorkspaceId).toBe(a.ws);
  });

  test("the audit trail is readable per workspace without a tenant transaction", async () => {
    const admin = await user();
    const a = await tenant();
    await appendAdminAudit(db.platform, {
      actorUserId: admin.id,
      permission: "subscriptions.grant",
      action: "entitlement.grant",
      targetType: "workspace",
      targetId: a.ws,
      targetWorkspaceId: a.ws,
    });
    const { entries } = await listAdminAudit(db.platform, { targetWorkspaceId: a.ws });
    expect(entries.length).toBeGreaterThanOrEqual(1);
  });
});

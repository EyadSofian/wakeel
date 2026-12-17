import { can } from "@wakeel/auth";
import {
  AddDealNoteRequest,
  AppError,
  AssignDealRequest,
  CancelTaskRequest,
  ChangeStageRequest,
  CompanyId,
  CompleteTaskRequest,
  CreateCompanyRequest,
  CreateCustomFieldRequest,
  CreateDealRequest,
  CreateLabelRequest,
  CreateLostReasonRequest,
  CreatePipelineRequest,
  CreateTaskRequest,
  CustomFieldId,
  DealId,
  DealListQuery,
  LabelId,
  LoseDealRequest,
  LostReasonId,
  PipelineId,
  ReassignTaskRequest,
  ReopenDealRequest,
  SetDealAttributesRequest,
  SetLineItemsRequest,
  SetNextStepRequest,
  TaskId,
  TaskListQuery,
  UpdateCompanyRequest,
  UpdateDealDetailsRequest,
  UpdateLabelRequest,
  UpdateLostReasonRequest,
  UpdatePipelineRequest,
  UpdateTaskRequest,
  WinDealRequest,
} from "@wakeel/contracts";
import * as crm from "@wakeel/crm/store";
import { setRecordLabels } from "@wakeel/crm/store";
import type { Database } from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { etag, expectedRevision } from "../revision";
import { auditActor, type MemberContext, requireMember, type StudioDeps } from "../studio";

export interface CrmRoutesDeps {
  studio: StudioDeps;
  db: Database;
  now?: () => Date;
}

const Pipe = z.object({ pipelineId: PipelineId });
const DealP = z.object({ dealId: DealId });
const TaskP = z.object({ taskId: TaskId });
const CompanyP = z.object({ companyId: CompanyId });
const LabelP = z.object({ labelId: LabelId });
const FieldP = z.object({ fieldId: CustomFieldId });
const ReasonP = z.object({ reasonId: LostReasonId });
const ContactLabels = z.strictObject({ labelIds: z.array(LabelId).max(20) });

const cursorOf = (v: { createdAt: string; id: string }) => Buffer.from(`${v.createdAt}|${v.id}`).toString("base64url");
const readCursor = (raw: string) => {
  const [createdAt, id] = Buffer.from(raw, "base64url").toString("utf8").split("|");
  const date = createdAt ? new Date(createdAt) : undefined;
  if (!date || Number.isNaN(date.getTime()) || !id) {
    throw new AppError("validation_failed", {}, { detail: "Reload the list to reset its cursor." });
  }
  return { createdAt: date, id };
};

/** End of the caller's current day, from their UTC offset in minutes. */
const dayEnd = (now: Date, offsetMinutes: number): Date => {
  const local = new Date(now.getTime() + offsetMinutes * 60_000);
  local.setUTCHours(23, 59, 59, 999);
  return new Date(local.getTime() - offsetMinutes * 60_000 + 1);
};

/**
 * The CRM API (ADR-115): pipelines, deals, tasks, companies, labels, custom fields and lost reasons.
 * Signed-in members only. Mutable documents use `ETag` and `If-Match`; every change that is not a
 * note is audited by id, stage name and status, never by the text a person wrote.
 */
export async function crmRoutes(app: FastifyInstance, deps: CrmRoutesDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId";
  const db = deps.db;
  const now = () => (deps.now ?? (() => new Date()))();
  const member = (request: FastifyRequest, reply: FastifyReply, permission: Parameters<typeof requireMember>[3]) =>
    requireMember(deps.studio, request, reply, permission);
  const dealViewer = (m: MemberContext) => ({ membershipId: m.membership.id, seeAll: true });
  const dealActor = (m: MemberContext) => ({
    membershipId: m.membership.id,
    canOverride: can(m.membership.role, "crm.override"),
    source: "user" as const,
  });
  const taskViewer = (m: MemberContext) => ({
    membershipId: m.membership.id,
    manage: can(m.membership.role, "task.manage"),
  });
  const withETag = <T extends { revision: number }>(reply: FastifyReply, doc: T): T => {
    void reply.header("etag", etag(doc.revision));
    return doc;
  };

  // Pipelines -----------------------------------------------------------------------------------

  app.get(`${root}/pipelines`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const includeArchived = (request.query as { includeArchived?: string }).includeArchived === "true";
    return {
      data: await db.withWorkspace(m.workspaceId, (tx) => crm.listPipelines(tx, { includeArchived })),
      nextCursor: null,
    };
  });

  app.post(`${root}/pipelines`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const body = CreatePipelineRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const p = await crm.createPipeline(tx, body);
      await audit(tx, auditActor(m, request), { action: "pipeline.created", target: { type: "pipeline", id: p.id } });
      return p;
    });
    return reply.code(201).header("etag", etag(created.revision)).send(created);
  });

  app.get(`${root}/pipelines/:pipelineId`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const { pipelineId } = pathParams(Pipe, request);
    return withETag(reply, await db.withWorkspace(m.workspaceId, (tx) => crm.getPipeline(tx, pipelineId)));
  });

  app.get(`${root}/pipelines/:pipelineId/usage`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const { pipelineId } = pathParams(Pipe, request);
    return db.withWorkspace(m.workspaceId, (tx) => crm.pipelineUsage(tx, pipelineId));
  });

  app.put(`${root}/pipelines/:pipelineId`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { pipelineId } = pathParams(Pipe, request);
    const body = UpdatePipelineRequest.parse(request.body);
    const revision = expectedRevision(request);
    const updated = await db.withWorkspace(m.workspaceId, async (tx) => {
      const p = await crm.updatePipeline(tx, pipelineId, body, revision, m.membership.id);
      await audit(tx, auditActor(m, request), {
        action: "pipeline.updated",
        target: { type: "pipeline", id: p.id },
        meta: { stages: p.stages.filter((s) => !s.archived).length, retired: body.retire.length },
      });
      return p;
    });
    return withETag(reply, updated);
  });

  app.post(`${root}/pipelines/:pipelineId/default`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { pipelineId } = pathParams(Pipe, request);
    const p = await db.withWorkspace(m.workspaceId, async (tx) => {
      const next = await crm.setDefaultPipeline(tx, pipelineId);
      await audit(tx, auditActor(m, request), {
        action: "pipeline.updated",
        target: { type: "pipeline", id: next.id },
        meta: { default: true },
      });
      return next;
    });
    return withETag(reply, p);
  });

  app.post(`${root}/pipelines/:pipelineId/archive`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { pipelineId } = pathParams(Pipe, request);
    const revision = expectedRevision(request);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await crm.archivePipeline(tx, pipelineId, revision);
      await audit(tx, auditActor(m, request), {
        action: "pipeline.archived",
        target: { type: "pipeline", id: pipelineId },
      });
    });
    return reply.code(204).send();
  });

  // Lost reasons --------------------------------------------------------------------------------

  app.get(`${root}/lost-reasons`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    return { data: await db.withWorkspace(m.workspaceId, crm.listLostReasons), nextCursor: null };
  });

  app.post(`${root}/lost-reasons`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const body = CreateLostReasonRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const r = await crm.createLostReason(tx, body);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "lost_reason", id: r.id },
        meta: { change: "created" },
      });
      return r;
    });
    return reply.code(201).send(created);
  });

  app.put(`${root}/lost-reasons/:reasonId`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { reasonId } = pathParams(ReasonP, request);
    const body = UpdateLostReasonRequest.parse(request.body);
    return db.withWorkspace(m.workspaceId, async (tx) => {
      const r = await crm.updateLostReason(tx, reasonId, body);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "lost_reason", id: r.id },
        meta: { change: "updated", active: r.active },
      });
      return r;
    });
  });

  // Labels and custom fields --------------------------------------------------------------------

  app.get(`${root}/labels`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const usage = (request.query as { usage?: string }).usage === "true";
    return { data: await db.withWorkspace(m.workspaceId, (tx) => crm.listLabels(tx, usage)), nextCursor: null };
  });

  app.post(`${root}/labels`, async (request, reply) => {
    const m = await member(request, reply, "crm.write");
    const body = CreateLabelRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const l = await crm.createLabel(tx, body);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "label", id: l.id },
        meta: { change: "created" },
      });
      return l;
    });
    return reply.code(201).header("etag", etag(created.revision)).send(created);
  });

  app.put(`${root}/labels/:labelId`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { labelId } = pathParams(LabelP, request);
    const body = UpdateLabelRequest.parse(request.body);
    const revision = expectedRevision(request);
    const updated = await db.withWorkspace(m.workspaceId, async (tx) => {
      const l = await crm.updateLabel(tx, labelId, body, revision);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "label", id: l.id },
        meta: { change: "updated" },
      });
      return l;
    });
    return withETag(reply, updated);
  });

  app.delete(`${root}/labels/:labelId`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { labelId } = pathParams(LabelP, request);
    const revision = expectedRevision(request);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await crm.deleteLabel(tx, labelId, revision);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "label", id: labelId },
        meta: { change: "deleted" },
      });
    });
    return reply.code(204).send();
  });

  app.put(`${root}/contacts/:contactId/labels`, async (request, reply) => {
    const m = await member(request, reply, "contact.write");
    const { contactId } = pathParams(z.object({ contactId: z.string().min(1) }), request);
    const body = ContactLabels.parse(request.body);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await setRecordLabels(tx, "contact", contactId, body.labelIds);
      await audit(tx, auditActor(m, request), {
        action: "contact.updated",
        target: { type: "contact", id: contactId },
        meta: { fields: ["labels"] },
      });
    });
    return reply.code(204).send();
  });

  app.get(`${root}/custom-fields`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const entity = (request.query as { entity?: string }).entity;
    return { data: await db.withWorkspace(m.workspaceId, (tx) => crm.listCustomFields(tx, entity)), nextCursor: null };
  });

  app.post(`${root}/custom-fields`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const body = CreateCustomFieldRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const f = await crm.createCustomField(tx, body);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "custom_field", id: f.id },
        meta: { change: "created", entity: f.entity },
      });
      return f;
    });
    return reply.code(201).send(created);
  });

  app.delete(`${root}/custom-fields/:fieldId`, async (request, reply) => {
    const m = await member(request, reply, "crm.configure");
    const { fieldId } = pathParams(FieldP, request);
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await crm.archiveCustomField(tx, fieldId);
      await audit(tx, auditActor(m, request), {
        action: "crm_setting.changed",
        target: { type: "custom_field", id: fieldId },
        meta: { change: "archived" },
      });
    });
    return reply.code(204).send();
  });

  // Companies -----------------------------------------------------------------------------------

  app.get(`${root}/companies`, async (request, reply) => {
    const m = await member(request, reply, "contact.read");
    const q = z
      .object({
        search: z.string().trim().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        cursor: z.string().optional(),
      })
      .parse(request.query);
    const rows = await db.withWorkspace(m.workspaceId, (tx) =>
      crm.listCompanies(tx, {
        limit: q.limit,
        ...(q.search ? { search: q.search } : {}),
        ...(q.cursor ? { cursor: readCursor(q.cursor) } : {}),
      }),
    );
    const data = rows.slice(0, q.limit);
    const last = data.at(-1);
    return { data, nextCursor: last && rows.length > q.limit ? cursorOf(last) : null };
  });

  app.post(`${root}/companies`, async (request, reply) => {
    const m = await member(request, reply, "contact.write");
    const body = CreateCompanyRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await crm.createCompany(tx, body);
      await audit(tx, auditActor(m, request), { action: "contact.created", target: { type: "company", id: c.id } });
      return c;
    });
    return reply.code(201).send(created);
  });

  app.get(`${root}/companies/:companyId`, async (request, reply) => {
    const m = await member(request, reply, "contact.read");
    const { companyId } = pathParams(CompanyP, request);
    return db.withWorkspace(m.workspaceId, (tx) => crm.getCompany(tx, companyId));
  });

  app.patch(`${root}/companies/:companyId`, async (request, reply) => {
    const m = await member(request, reply, "contact.write");
    const { companyId } = pathParams(CompanyP, request);
    const body = UpdateCompanyRequest.parse(request.body);
    return db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await crm.updateCompany(tx, companyId, body);
      await audit(tx, auditActor(m, request), { action: "contact.updated", target: { type: "company", id: c.id } });
      return c;
    });
  });

  // Deals ---------------------------------------------------------------------------------------

  app.get(`${root}/deals`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const q = DealListQuery.parse(request.query);
    const rows = await db.withWorkspace(m.workspaceId, (tx) =>
      crm.listDeals(tx, q, dealViewer(m), q.cursor ? readCursor(q.cursor) : undefined),
    );
    const data = rows.slice(0, q.limit);
    const last = data.at(-1);
    return { data, nextCursor: last && rows.length > q.limit ? cursorOf(last) : null };
  });

  app.get(`${root}/deals/summary`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const q = z.object({ pipelineId: PipelineId.optional(), labelId: LabelId.optional() }).parse(request.query);
    return db.withWorkspace(m.workspaceId, (tx) => crm.dealSummary(tx, q, dealViewer(m), now()));
  });

  app.post(`${root}/deals`, async (request, reply) => {
    const m = await member(request, reply, "crm.write");
    const body = CreateDealRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const d = await crm.createDeal(tx, body, dealActor(m), { canAssign: can(m.membership.role, "inbox.assign") });
      await audit(tx, auditActor(m, request), {
        action: "deal.created",
        target: { type: "deal", id: d.id },
        meta: { pipelineId: d.pipelineId, stage: d.stageName },
      });
      return d;
    });
    return reply.code(201).header("etag", etag(created.revision)).send(created);
  });

  app.get(`${root}/deals/:dealId`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const { dealId } = pathParams(DealP, request);
    return withETag(reply, await db.withWorkspace(m.workspaceId, (tx) => crm.getDeal(tx, dealId, dealViewer(m))));
  });

  app.get(`${root}/deals/:dealId/timeline`, async (request, reply) => {
    const m = await member(request, reply, "crm.read");
    const { dealId } = pathParams(DealP, request);
    return {
      data: await db.withWorkspace(m.workspaceId, (tx) => crm.dealTimeline(tx, dealId, dealViewer(m))),
      nextCursor: null,
    };
  });

  /** One route per deal action, each on a locked row with the revision the client edited. */
  const dealAction = <B>(
    path: string,
    permission: Parameters<typeof requireMember>[3],
    schema: z.ZodType<B>,
    action: "deal.updated" | "deal.stage_changed" | "deal.won" | "deal.lost" | "deal.reopened" | "deal.assigned",
    run: (
      tx: Parameters<Parameters<Database["withWorkspace"]>[1]>[0],
      dealId: string,
      body: B,
      revision: number,
      m: MemberContext,
    ) => ReturnType<typeof crm.getDeal>,
    method: "post" | "put" | "patch" = "post",
  ) => {
    app[method](`${root}/deals/:dealId/${path}`, async (request, reply) => {
      const m = await member(request, reply, permission);
      const { dealId } = pathParams(DealP, request);
      const body = schema.parse(request.body ?? {});
      const revision = expectedRevision(request);
      const deal = await db.withWorkspace(m.workspaceId, async (tx) => {
        const d = await run(tx, dealId, body, revision, m);
        await audit(tx, auditActor(m, request), {
          action,
          target: { type: "deal", id: d.id },
          meta: {
            stage: d.stageName,
            status: d.status,
            ...(path === "stage" ? { source: d.history.at(-1)?.source } : {}),
          },
        });
        return d;
      });
      return withETag(reply, deal);
    });
  };

  dealAction(
    "details",
    "crm.write",
    UpdateDealDetailsRequest,
    "deal.updated",
    (tx, id, b, rev, m) => crm.updateDealDetails(tx, id, b, rev, dealActor(m), dealViewer(m)),
    "patch",
  );
  dealAction("stage", "crm.write", ChangeStageRequest, "deal.stage_changed", (tx, id, b, rev, m) =>
    crm.changeStage(tx, id, b, rev, dealActor(m), dealViewer(m)),
  );
  dealAction("win", "crm.write", WinDealRequest, "deal.won", (tx, id, b, rev, m) =>
    crm.winDeal(tx, id, b, rev, dealActor(m), dealViewer(m), now()),
  );
  dealAction("lose", "crm.write", LoseDealRequest, "deal.lost", (tx, id, b, rev, m) =>
    crm.loseDeal(tx, id, b, rev, dealActor(m), dealViewer(m), now()),
  );
  dealAction("reopen", "crm.write", ReopenDealRequest, "deal.reopened", (tx, id, b, rev, m) =>
    crm.reopenDeal(tx, id, b.reason, rev, dealActor(m), dealViewer(m)),
  );
  dealAction(
    "next-step",
    "crm.write",
    SetNextStepRequest,
    "deal.updated",
    (tx, id, b, rev, m) => crm.setNextStep(tx, id, b, rev, dealActor(m), dealViewer(m)),
    "put",
  );
  dealAction(
    "lines",
    "crm.write",
    SetLineItemsRequest,
    "deal.updated",
    (tx, id, b, rev, m) => crm.setLineItems(tx, id, b, rev, dealActor(m), dealViewer(m)),
    "put",
  );
  dealAction(
    "attributes",
    "crm.write",
    SetDealAttributesRequest,
    "deal.updated",
    (tx, id, b, rev, m) => crm.setDealAttributes(tx, id, b, rev, dealViewer(m)),
    "put",
  );
  dealAction(
    "owner",
    "inbox.assign",
    AssignDealRequest,
    "deal.assigned",
    (tx, id, b, rev, m) => crm.assignDeal(tx, id, b.ownerMembershipId, rev, dealViewer(m)),
    "put",
  );

  app.post(`${root}/deals/:dealId/notes`, async (request, reply) => {
    const m = await member(request, reply, "crm.write");
    const { dealId } = pathParams(DealP, request);
    const body = AddDealNoteRequest.parse(request.body);
    const note = await db.withWorkspace(m.workspaceId, (tx) =>
      crm.addDealNote(tx, dealId, body.body, m.membership.id, dealViewer(m)),
    );
    return reply.code(201).send(note);
  });

  // Tasks ---------------------------------------------------------------------------------------

  app.get(`${root}/tasks`, async (request, reply) => {
    const m = await member(request, reply, "task.read");
    const q = TaskListQuery.parse(request.query);
    const at = now();
    const rows = await db.withWorkspace(m.workspaceId, (tx) =>
      crm.listTasks(
        tx,
        q,
        taskViewer(m),
        at,
        dayEnd(at, q.tzOffsetMinutes),
        q.cursor ? readCursor(q.cursor) : undefined,
      ),
    );
    const data = rows.slice(0, q.limit);
    const last = data.at(-1);
    return { data, nextCursor: last && rows.length > q.limit ? cursorOf(last) : null };
  });

  app.get(`${root}/tasks/summary`, async (request, reply) => {
    const m = await member(request, reply, "task.read");
    const { tzOffsetMinutes } = z.object({ tzOffsetMinutes: TaskListQuery.shape.tzOffsetMinutes }).parse(request.query);
    const at = now();
    return db.withWorkspace(m.workspaceId, (tx) => crm.taskSummary(tx, taskViewer(m), at, dayEnd(at, tzOffsetMinutes)));
  });

  app.post(`${root}/tasks`, async (request, reply) => {
    const m = await member(request, reply, "task.write");
    const body = CreateTaskRequest.parse(request.body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const t = await crm.createTask(
        tx,
        body,
        { membershipId: m.membership.id, manage: can(m.membership.role, "task.manage") },
        now(),
      );
      await audit(tx, auditActor(m, request), {
        action: "task.created",
        target: { type: "task", id: t.id },
        meta: { dealId: t.dealId, assignee: t.assigneeMembershipId },
      });
      return t;
    });
    return reply.code(201).header("etag", etag(created.revision)).send(created);
  });

  app.get(`${root}/tasks/:taskId`, async (request, reply) => {
    const m = await member(request, reply, "task.read");
    const { taskId } = pathParams(TaskP, request);
    return withETag(
      reply,
      await db.withWorkspace(m.workspaceId, (tx) => crm.getTask(tx, taskId, taskViewer(m), now())),
    );
  });

  app.put(`${root}/tasks/:taskId`, async (request, reply) => {
    const m = await member(request, reply, "task.write");
    const { taskId } = pathParams(TaskP, request);
    const body = UpdateTaskRequest.parse(request.body);
    const revision = expectedRevision(request);
    const t = await db.withWorkspace(m.workspaceId, async (tx) => {
      const next = await crm.updateTask(tx, taskId, body, revision, taskViewer(m), now());
      await audit(tx, auditActor(m, request), { action: "task.updated", target: { type: "task", id: next.id } });
      return next;
    });
    return withETag(reply, t);
  });

  const taskAction = (
    path: string,
    action: "task.completed" | "task.cancelled" | "task.updated",
    run: (
      tx: Parameters<Parameters<Database["withWorkspace"]>[1]>[0],
      id: string,
      body: Record<string, unknown>,
      revision: number | undefined,
      m: MemberContext,
    ) => ReturnType<typeof crm.getTask>,
    schema: z.ZodType<Record<string, unknown>>,
  ) => {
    app.post(`${root}/tasks/:taskId/${path}`, async (request, reply) => {
      const m = await member(request, reply, "task.write");
      const { taskId } = pathParams(TaskP, request);
      const body = schema.parse(request.body ?? {});
      const header = request.headers["if-match"];
      const revision = header ? expectedRevision(request) : undefined;
      const t = await db.withWorkspace(m.workspaceId, async (tx) => {
        const next = await run(tx, taskId, body, revision, m);
        await audit(tx, auditActor(m, request), { action, target: { type: "task", id: next.id } });
        return next;
      });
      return withETag(reply, t);
    });
  };
  taskAction(
    "complete",
    "task.completed",
    (tx, id, b, rev, m) => crm.completeTask(tx, id, b["outcome"] as string | undefined, rev, taskViewer(m), now()),
    CompleteTaskRequest,
  );
  taskAction(
    "cancel",
    "task.cancelled",
    (tx, id, b, rev, m) => crm.cancelTask(tx, id, b["reason"] as string | undefined, rev, taskViewer(m), now()),
    CancelTaskRequest,
  );
  taskAction(
    "reopen",
    "task.updated",
    (tx, id, _b, rev, m) => crm.reopenTask(tx, id, rev, taskViewer(m), now()),
    z.strictObject({}),
  );

  app.post(`${root}/tasks/:taskId/reassign`, async (request, reply) => {
    const m = await member(request, reply, "task.manage");
    const { taskId } = pathParams(TaskP, request);
    const body = ReassignTaskRequest.parse(request.body);
    const revision = expectedRevision(request);
    const t = await db.withWorkspace(m.workspaceId, async (tx) => {
      const next = await crm.reassignTask(tx, taskId, body.assigneeMembershipId, revision, taskViewer(m), now());
      await audit(tx, auditActor(m, request), {
        action: "task.reassigned",
        target: { type: "task", id: next.id },
        meta: { assignee: next.assigneeMembershipId },
      });
      return next;
    });
    return withETag(reply, t);
  });
}

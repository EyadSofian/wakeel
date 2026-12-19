import {
  AddAgencyMemberRequest,
  AgencyClientSummary,
  AgencyId,
  AgencyMemberId,
  AgencyMemberSummary,
  AgencySummary,
  AppError,
  CreateAgencyRequest,
  CreateClientRequest,
  GrantClientAccessRequest,
  UpdateClientRequest,
  WorkspaceId,
} from "@wakeel/contracts";
import {
  type AgencyContext,
  accessOf,
  addAgencyMember,
  agenciesForUser,
  createAgency,
  createClient,
  effectiveCapabilities,
  effectiveLimits,
  grantClientAccess,
  listAgencyMembers,
  listClients,
  removeAgencyMember,
  requireAgency,
  revokeClientAccess,
  setClientStatus,
} from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { requireSession } from "../session";
import { auditActor, requireMember, requireVerifiedEmail, type StudioDeps } from "../studio";

/**
 * Agencies (ADR-085 §2.4). Every route decides on the server from the agency tables
 * (`requireAgency`, default-deny). Reaching a client's data is never done here: these routes only
 * provision and revoke memberships in client workspaces, and the client workspace's own routes
 * (with `withWorkspace` and RLS) serve its data to whoever is a member.
 */

const AgencyParams = z.object({ agencyId: AgencyId });
const ClientParams = AgencyParams.extend({ workspaceId: WorkspaceId });
const MemberParams = AgencyParams.extend({ memberId: AgencyMemberId });
const ClientMemberParams = ClientParams.extend({ memberId: AgencyMemberId });

const summary = (c: AgencyContext) =>
  AgencySummary.parse({
    id: c.agency.id,
    name: c.agency.name,
    homeWorkspaceId: c.agency.homeWorkspaceId,
    status: c.agency.status,
    role: c.member.role,
    permissions: [...c.permissions],
    createdAt: c.agency.createdAt.toISOString(),
  });

export async function agencyRoutes(app: FastifyInstance, deps: StudioDeps) {
  async function user(request: FastifyRequest, reply: FastifyReply) {
    if (request.headers.authorization !== undefined) throw new AppError("forbidden");
    const session = await requireSession(deps.auth, deps.studioOrigin, request, reply);
    requireVerifiedEmail(session, deps.emailVerificationEnforcedFrom);
    return session;
  }

  /** A workspace on a plan with the agency capability (the Agency plan) can open an agency. */
  app.post("/v1/workspaces/:workspaceId/agency", async (request, reply) => {
    const ctx = await requireMember(deps, request, reply, "workspace.update");
    if (ctx.membership.role !== "owner") throw new AppError("forbidden");
    const body = CreateAgencyRequest.parse(request.body);
    const caps = await deps.db.withWorkspace(ctx.workspaceId, (tx) => effectiveCapabilities(tx, deps.now()));
    if (!caps.agency) {
      throw new AppError("plan_limit_reached", { limit: "0", resource: "agencies (the Agency plan includes one)" });
    }
    const agency = await createAgency(deps.db, {
      name: body.name,
      homeWorkspaceId: ctx.workspaceId,
      ownerUserId: ctx.session.user.id,
    });
    await deps.db.withWorkspace(ctx.workspaceId, (tx) =>
      audit(tx, auditActor(ctx, request), {
        action: "agency.created",
        target: { type: "agency", id: agency.id },
        meta: { name: agency.name },
      }),
    );
    const [mine] = (await agenciesForUser(deps.db, ctx.session.user.id)).filter((c) => c.agency.id === agency.id);
    return reply.code(201).send(summary(mine as AgencyContext));
  });

  app.get("/v1/agencies", async (request, reply) => {
    const session = await user(request, reply);
    return { data: (await agenciesForUser(deps.db, session.user.id)).map(summary) };
  });

  app.get("/v1/agencies/:agencyId", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId } = pathParams(AgencyParams, request);
    return summary(await requireAgency(deps.db, session.user.id, agencyId, "agency.read"));
  });

  app.get("/v1/agencies/:agencyId/clients", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId } = pathParams(AgencyParams, request);
    const ctx = await requireAgency(deps.db, session.user.id, agencyId, "agency.read");
    const manages = ctx.permissions.includes("clients.manage");
    const mine = new Set((await accessOf(deps.db, [ctx.member.id])).map((a) => a.workspaceId));
    const clients = await listClients(deps.db, agencyId);
    return {
      data: clients
        // People who do not manage clients only see the clients they were given.
        .filter((c) => manages || mine.has(c.workspaceId))
        .map((c) =>
          AgencyClientSummary.parse({
            ...c,
            createdAt: c.createdAt.toISOString(),
            canOpen: manages || mine.has(c.workspaceId),
          }),
        ),
    };
  });

  app.post("/v1/agencies/:agencyId/clients", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId } = pathParams(AgencyParams, request);
    const ctx = await requireAgency(deps.db, session.user.id, agencyId, "clients.create");
    const body = CreateClientRequest.parse(request.body);
    // The agency's plan (on its home workspace) caps how many client workspaces it may have.
    const { limits } = await deps.db.withWorkspace(ctx.agency.homeWorkspaceId, (tx) => effectiveLimits(tx, deps.now()));
    const cap = limits?.clientWorkspaces ?? 0;
    const existing = (await listClients(deps.db, agencyId)).length;
    if (existing + 1 > cap) {
      throw new AppError("plan_limit_reached", { limit: String(cap), resource: "client workspaces" });
    }
    const client = await createClient(deps.db, { agency: ctx.agency, clientName: body.clientName, slug: body.slug });
    return reply
      .code(201)
      .send(AgencyClientSummary.parse({ ...client, createdAt: client.createdAt.toISOString(), canOpen: true }));
  });

  app.patch("/v1/agencies/:agencyId/clients/:workspaceId", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId, workspaceId } = pathParams(ClientParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "clients.manage");
    const body = UpdateClientRequest.parse(request.body);
    await setClientStatus(deps.db, { agencyId, workspaceId, status: body.status });
    return reply.code(204).send();
  });

  app.get("/v1/agencies/:agencyId/members", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId } = pathParams(AgencyParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "members.manage");
    return { data: (await listAgencyMembers(deps.db, agencyId)).map((m) => AgencyMemberSummary.parse(m)) };
  });

  app.post("/v1/agencies/:agencyId/members", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId } = pathParams(AgencyParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "members.manage");
    const body = AddAgencyMemberRequest.parse(request.body);
    const member = await addAgencyMember(deps.db, { agencyId, email: body.email, role: body.role });
    return reply.code(201).send({ id: member.id, role: member.role });
  });

  app.delete("/v1/agencies/:agencyId/members/:memberId", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId, memberId } = pathParams(MemberParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "members.manage");
    await removeAgencyMember(deps.db, { agencyId, memberId });
    return reply.code(204).send();
  });

  app.put("/v1/agencies/:agencyId/clients/:workspaceId/access", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId, workspaceId } = pathParams(ClientParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "clients.manage");
    const body = GrantClientAccessRequest.parse(request.body);
    await grantClientAccess(deps.db, { agencyId, workspaceId, memberId: body.memberId, role: body.role });
    return reply.code(204).send();
  });

  app.delete("/v1/agencies/:agencyId/clients/:workspaceId/access/:memberId", async (request, reply) => {
    const session = await user(request, reply);
    const { agencyId, workspaceId, memberId } = pathParams(ClientMemberParams, request);
    await requireAgency(deps.db, session.user.id, agencyId, "clients.manage");
    await revokeClientAccess(deps.db, { agencyId, workspaceId, memberId });
    return reply.code(204).send();
  });
}

import {
  checkCredentials,
  type DatabasePort,
  databaseServer,
  type HttpPort,
  type MailPort,
  prepareLookup,
  revokeZohoToken,
  storedRequest,
} from "@wakeel/connectors";
import {
  AppError,
  CreateIntegrationRequest,
  DatabaseRows,
  DatabaseTables,
  IntegrationConnectionId,
  IntegrationList,
  IntegrationListQuery,
  TryDatabaseQuery,
  UpdateIntegrationRequest,
} from "@wakeel/contracts";
import {
  createIntegration,
  deleteIntegration,
  getIntegration,
  listIntegrations,
  openIntegrationSecrets,
  setIntegrationStatus,
  updateIntegration,
} from "@wakeel/db";
import { audit } from "@wakeel/telemetry";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { etag, expectedRevision } from "../revision";
import { auditActor, requireMember, type StudioDeps } from "../studio";

const IntegrationP = z.object({ integrationId: IntegrationConnectionId });

export interface IntegrationRoutesDeps {
  studio: StudioDeps;
  /** The network for credential checks, through egress for this workspace (CLAUDE.md §9). */
  http: (workspaceId: string) => HttpPort;
  /** The same for a mailbox's sign-in check (ADR-130). */
  mail: (workspaceId: string) => MailPort;
  /** The same for a customer's database (ADR-137). */
  database: (workspaceId: string) => DatabasePort;
  /** The address our calls leave from, for a customer's firewall. */
  outboundAddress?: string | undefined;
  now?: () => Date;
}

/**
 * Integration connections (ADR-120 §1, §1a). Connecting checks the details with the provider first
 * and saves only what it accepted; the credentials are sealed and no response carries them. The
 * check runs outside the database transaction, so a slow provider never holds a connection open.
 */
export async function integrationRoutes(app: FastifyInstance, deps: IntegrationRoutesDeps): Promise<void> {
  const root = "/v1/workspaces/:workspaceId/integrations";
  const { db } = deps.studio;
  const now = deps.now ?? (() => new Date());

  const ports = (workspaceId: string) => ({
    http: deps.http(workspaceId),
    mail: deps.mail(workspaceId),
    database: deps.database(workspaceId),
    now,
  });

  /** The stored database behind a connection, for the builder's own use of it. */
  const openDatabase = async (workspaceId: string, integrationId: string) => {
    const { connection, opened } = await db.withWorkspace(workspaceId, async (tx) => {
      const connection = await getIntegration(tx, integrationId);
      if (connection.provider !== "database") throw new AppError("not_found");
      return { connection, opened: await openIntegrationSecrets(tx, deps.studio.keyring, integrationId) };
    });
    const creds = storedRequest(connection.provider, connection.name, opened.settings, opened.secrets);
    if (creds?.provider !== "database")
      throw new AppError("integration_credentials_rejected", { provider: "The database" });
    return databaseServer(creds);
  };

  const check = async (workspaceId: string, request: CreateIntegrationRequest) => {
    const result = await checkCredentials(request, ports(workspaceId));
    if (!result.ok) throw new AppError(result.code, { provider: result.provider, detail: result.detail });
    return result;
  };

  app.get(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.read");
    const { cursor, limit } = IntegrationListQuery.parse(request.query);
    const rows = await db.withWorkspace(m.workspaceId, (tx) => listIntegrations(tx, { cursor, limit: limit + 1 }));
    const data = rows.slice(0, limit);
    return IntegrationList.parse({
      data,
      nextCursor: rows.length > limit ? data.at(-1)?.id : null,
      outboundAddress: deps.outboundAddress ?? null,
    });
  });

  app.post(root, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const body = CreateIntegrationRequest.parse(request.body);
    const checked = await check(m.workspaceId, body);
    const created = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await createIntegration(tx, deps.studio.keyring, {
        provider: body.provider,
        name: body.name,
        settings: checked.settings,
        secrets: checked.secrets,
        userId: m.session.user.id,
        checkedAt: now(),
      });
      await audit(tx, auditActor(m, request), {
        action: "integration.connected",
        target: { type: "integration", id: c.id },
        meta: { provider: c.provider, name: c.name },
      });
      return c;
    });
    return reply.code(201).header("etag", etag(created.revision)).header("cache-control", "no-store").send(created);
  });

  app.get(`${root}/:integrationId`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.read");
    const { integrationId } = pathParams(IntegrationP, request);
    const c = await db.withWorkspace(m.workspaceId, (tx) => getIntegration(tx, integrationId));
    return reply.header("etag", etag(c.revision)).send(c);
  });

  app.patch(`${root}/:integrationId`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const { integrationId } = pathParams(IntegrationP, request);
    const body = UpdateIntegrationRequest.parse(request.body);
    const revision = expectedRevision(request);
    const current = await db.withWorkspace(m.workspaceId, (tx) => getIntegration(tx, integrationId));
    if (current.revision !== revision) throw new AppError("revision_conflict");
    if (body.credentials && body.credentials.provider !== current.provider) {
      throw new AppError("validation_failed");
    }
    const checked = body.credentials ? await check(m.workspaceId, body.credentials) : undefined;
    const name = body.name ?? body.credentials?.name;
    const updated = await db.withWorkspace(m.workspaceId, async (tx) => {
      const c = await updateIntegration(tx, deps.studio.keyring, integrationId, revision, {
        ...(name !== undefined ? { name } : {}),
        ...(checked ? { credentials: { settings: checked.settings, secrets: checked.secrets, checkedAt: now() } } : {}),
      });
      await audit(tx, auditActor(m, request), {
        action: checked ? "integration.credentials_replaced" : "integration.renamed",
        target: { type: "integration", id: c.id },
        meta: { provider: c.provider, name: c.name },
      });
      return c;
    });
    return reply.header("etag", etag(updated.revision)).header("cache-control", "no-store").send(updated);
  });

  /** Runs the same check again with the stored details and records the outcome. */
  app.post(`${root}/:integrationId/check`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const { integrationId } = pathParams(IntegrationP, request);
    const stored = await db.withWorkspace(m.workspaceId, async (tx) => ({
      connection: await getIntegration(tx, integrationId),
      opened: await openIntegrationSecrets(tx, deps.studio.keyring, integrationId),
    }));
    const original = storedRequest(
      stored.connection.provider,
      stored.connection.name,
      stored.opened.settings,
      stored.opened.secrets,
    );
    const result = original
      ? await checkCredentials(original, ports(m.workspaceId))
      : {
          ok: false as const,
          code: "integration_credentials_rejected" as const,
          provider: "",
          detail: "Connect again.",
        };
    const status = result.ok ? "connected" : result.code === "integration_unreachable" ? "error" : "expired";
    const detail = result.ok ? null : result.detail;
    const c = await db.withWorkspace(m.workspaceId, (tx) =>
      setIntegrationStatus(tx, integrationId, stored.connection.revision, status, detail, now()),
    );
    return reply.header("etag", etag(c.revision)).send(c);
  });

  /** ADR-137 §5: what a query can read, so a builder can write it without leaving the page. */
  app.get(`${root}/:integrationId/tables`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const { integrationId } = pathParams(IntegrationP, request);
    const server = await openDatabase(m.workspaceId, integrationId);
    const { rows, more } = await deps.database(m.workspaceId)(server, {
      tables: true,
      maxRows: 3_000,
      maxBytes: 2_000_000,
    });
    const tables = new Map<string, { name: string; type: string }[]>();
    for (const [table, column, type] of rows) {
      const name = String(table);
      const columns = tables.get(name) ?? [];
      columns.push({ name: String(column), type: String(type ?? "") });
      tables.set(name, columns);
    }
    return reply
      .header("cache-control", "no-store")
      .send(DatabaseTables.parse({ tables: [...tables].map(([name, columns]) => ({ name, columns })), more }));
  });

  /** Runs a lookup with sample values and answers its first rows. Nothing is saved or logged. */
  app.post(`${root}/:integrationId/query`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const { integrationId } = pathParams(IntegrationP, request);
    const { query, parameters, values } = TryDatabaseQuery.parse(request.body);
    const server = await openDatabase(m.workspaceId, integrationId);
    // The builder stands in for both the model and the customer, so every value comes from the form.
    const lookup = prepareLookup(
      server.engine,
      { query, parameters: parameters.map(({ endUser: _, ...p }) => p) },
      values,
      undefined,
    );
    const rows = await deps.database(m.workspaceId)(server, { query: lookup, maxRows: 5, maxCell: 500 });
    return reply.header("cache-control", "no-store").send(DatabaseRows.parse(rows));
  });

  app.delete(`${root}/:integrationId`, async (request, reply) => {
    const m = await requireMember(deps.studio, request, reply, "integration.manage");
    const { integrationId } = pathParams(IntegrationP, request);
    const { connection, zoho } = await db.withWorkspace(m.workspaceId, async (tx) => {
      const connection = await getIntegration(tx, integrationId);
      const opened =
        connection.provider === "zoho_crm"
          ? await openIntegrationSecrets(tx, deps.studio.keyring, integrationId)
          : undefined;
      const zoho = opened ? storedRequest(connection.provider, connection.name, opened.settings, opened.secrets) : null;
      return { connection, zoho };
    });
    if (connection.provider === "zoho_crm") {
      if (zoho?.provider !== "zoho_crm")
        throw new AppError("integration_credentials_rejected", { provider: "Zoho CRM" });
      const result = await revokeZohoToken(zoho, deps.http(m.workspaceId));
      if (!result.ok) throw new AppError(result.code, { provider: result.provider, detail: result.detail });
    }
    await db.withWorkspace(m.workspaceId, async (tx) => {
      await deleteIntegration(tx, integrationId, connection.revision);
      await audit(tx, auditActor(m, request), {
        action: "integration.disconnected",
        target: { type: "integration", id: integrationId },
        meta: { provider: connection.provider, name: connection.name },
      });
    });
    return reply.code(204).send();
  });
}

import { createHash } from "node:crypto";
import type { AgentPorts } from "@wakeel/agents";
import {
  type ConnectorSession,
  databaseServer,
  exchangeSheetsToken,
  type HttpPort,
  lookupOf,
  mailNotSent,
  prepareConnectorAction,
  prepareEmailAction,
  prepareLookup,
  refreshZohoToken,
  rowsForModel,
  storedRequest,
} from "@wakeel/connectors";
import { AppError } from "@wakeel/contracts";
import {
  canonicalJson,
  claimAgentEmail,
  claimConnectorWrite,
  confirmConnectorWrite,
  EMAILS_PER_CONVERSATION,
  EMAILS_PER_WORKSPACE_DAY,
  emailWithinLimits,
  findConnectorWrite,
  getIntegration,
  markAgentEmailSent,
  openIntegrationSecrets,
  releaseAgentEmail,
  releaseConnectorWrite,
  setIntegrationStatus,
} from "@wakeel/db";
import { z } from "zod";
import { mailSender } from "./alerts";
import type { AgentPortDeps, AgentTurnContext } from "./ports";

type ConnectorDeps = Pick<AgentPortDeps, "db" | "egress" | "now"> &
  Required<Pick<AgentPortDeps, "keyring">> &
  Pick<AgentPortDeps, "onConnectorConnection" | "mail" | "databases" | "endUser">;

/** Resolves only a workspace-scoped, builder-pinned connection and dispatches through egress. */
export function connectorPort(deps: ConnectorDeps, turn: AgentTurnContext): NonNullable<AgentPorts["connector"]> {
  return {
    async run({ tool, input, idempotencyKey, signal }) {
      if (tool.connector === "email") return sendEmail(deps, turn, { tool, input, idempotencyKey, signal });
      if (tool.connector === "database") return lookUp(deps, turn, { tool, input, idempotencyKey, signal });
      let action: ReturnType<typeof prepareConnectorAction>;
      try {
        action = prepareConnectorAction(tool, input);
      } catch (error) {
        if (error instanceof z.ZodError)
          throw new AppError(
            "validation_failed",
            {},
            {
              detail: "Check the configured resource and the tool inputs.",
            },
          );
        throw error;
      }
      if (action.writes && turn.mode !== "live") throw new AppError("connector_test_write_requires_confirmation");
      const signalWithDeadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
      signalWithDeadline.throwIfAborted();
      const { connection, opened } = await deps.db.withWorkspace(turn.workspaceId, async (r) => {
        const connection = await getIntegration(r, tool.connectionId);
        if (connection.provider !== tool.connector) throw new AppError("not_found");
        return { connection, opened: await openIntegrationSecrets(r, deps.keyring, connection.id) };
      });
      deps.onConnectorConnection?.(tool.name, connection.name);
      const creds = storedRequest(connection.provider, connection.name, opened.settings, opened.secrets);
      if (!creds || creds.provider === "email" || creds.provider === "database")
        throw new AppError("connector_request_failed");

      const identity = action.writes ? writeIdentity(turn, { tool, input, idempotencyKey }) : undefined;
      if (identity) {
        const previous = await deps.db.withWorkspace(turn.workspaceId, (r) => findConnectorWrite(r, identity));
        if (previous?.kind === "confirmed") return previous.result;
        if (previous?.kind === "uncertain") throw new AppError("connector_write_uncertain");
      }
      const http: HttpPort = async (req) => {
        signalWithDeadline.throwIfAborted();
        const response = await deps.egress({
          workspaceId: turn.workspaceId,
          url: req.url,
          method: req.method,
          headers: req.headers ?? {},
          ...(req.body !== undefined ? { body: req.body } : {}),
          timeoutMs: req.timeoutMs ?? 10_000,
          signal: signalWithDeadline,
        });
        return {
          status: response.status,
          headers: response.headers,
          text: Buffer.from(response.body).toString("utf8"),
        };
      };
      let session: ConnectorSession;
      if (creds.provider === "odoo") {
        const uid = Number(opened.secrets["uid"]);
        if (!Number.isSafeInteger(uid) || uid < 1) throw new AppError("connector_request_failed");
        session = {
          accessToken: creds.apiKey,
          apiOrigin: creds.url,
          odoo: { database: creds.database, uid },
          redact: Object.values(opened.secrets),
        };
      } else {
        const token =
          creds.provider === "google_sheets"
            ? await exchangeSheetsToken(creds.serviceAccountJson, http, deps.now())
            : await refreshZohoToken(creds, http);
        if (!token.ok) {
          if (token.code !== "integration_unreachable") {
            await deps.db.withWorkspace(turn.workspaceId, (r) =>
              setIntegrationStatus(r, connection.id, connection.revision, "expired", token.detail, deps.now()),
            );
          }
          throw new AppError(token.code, { provider: token.provider });
        }
        session = {
          accessToken: token.accessToken,
          apiOrigin: "apiOrigin" in token ? String(token.apiOrigin) : "https://sheets.googleapis.com",
          redact: [...Object.values(opened.secrets), ...("privateKey" in token ? [token.privateKey] : [])],
        };
      }
      if (!identity) return action.send(http, session);
      signalWithDeadline.throwIfAborted();
      const claim = await deps.db.withWorkspace(turn.workspaceId, (r) => claimConnectorWrite(r, identity));
      if (claim.kind === "confirmed") return claim.result;
      if (claim.kind === "uncertain") throw new AppError("connector_write_uncertain");
      try {
        const result = await action.send(http, session);
        await deps.db.withWorkspace(turn.workspaceId, (r) => confirmConnectorWrite(r, { ...identity, result }));
        return result;
      } catch {
        throw new AppError("connector_write_uncertain");
      }
    },
  };
}

type Call = Parameters<NonNullable<AgentPorts["connector"]>["run"]>[0];

function writeIdentity(turn: AgentTurnContext, { tool, input, idempotencyKey }: Omit<Call, "signal">) {
  const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
  return {
    callKey: hash([turn.botId, idempotencyKey]),
    fingerprint: hash([tool.connectionId, tool.connector, tool.action, tool.fixed, input]),
  };
}

/** The agent waits this long for a customer's database; a slower query needs an index, not patience. */
const LOOKUP_TIMEOUT_MS = 8_000;

/** ADR-137 §3: runs the builder's query with the model's values and the customer's own. It only reads. */
async function lookUp(deps: ConnectorDeps, turn: AgentTurnContext, { tool, input, signal }: Call) {
  if (!deps.databases) throw new AppError("connector_request_failed");
  const { connection, opened } = await deps.db.withWorkspace(turn.workspaceId, async (r) => {
    const connection = await getIntegration(r, tool.connectionId);
    if (connection.provider !== "database") throw new AppError("not_found");
    return { connection, opened: await openIntegrationSecrets(r, deps.keyring, connection.id) };
  });
  deps.onConnectorConnection?.(tool.name, connection.name);
  const creds = storedRequest(connection.provider, connection.name, opened.settings, opened.secrets);
  if (creds?.provider !== "database") throw new AppError("connector_request_failed");
  const { limit, ...lookup } = lookupOf(tool.fixed);
  const query = prepareLookup(
    creds.engine,
    lookup,
    z.record(z.string(), z.unknown()).catch({}).parse(input),
    deps.endUser?.attributes,
  );
  try {
    const rows = await deps.databases(turn.workspaceId)(
      databaseServer(creds),
      { query, maxRows: limit, timeoutMs: LOOKUP_TIMEOUT_MS },
      signal,
    );
    return rowsForModel(rows);
  } catch (error) {
    if (error instanceof AppError && error.code === "database_login_rejected")
      await deps.db
        .withWorkspace(turn.workspaceId, (r) =>
          setIntegrationStatus(r, connection.id, connection.revision, "expired", error.title, deps.now()),
        )
        // Someone edited the connection meanwhile: their newer check stands.
        .catch(() => undefined);
    // The database's own words name its tables; they are for the builder's test, not for the model.
    if (error instanceof AppError && error.code === "database_query_failed") throw new AppError(error.code);
    throw error;
  }
}

const Address = z.email().max(200);

/**
 * ADR-130 §2: one e-mail to the person in this conversation. The address is the one on their account
 * unless the card lets the customer give another; the model can never add a second one. The write
 * receipt stops a repeat, and is freed only when the mail server certainly took nothing.
 */
async function sendEmail(deps: ConnectorDeps, turn: AgentTurnContext, call: Call) {
  const { tool, input } = call;
  let email: ReturnType<typeof prepareEmailAction>;
  try {
    email = prepareEmailAction(tool, input);
  } catch (error) {
    if (error instanceof z.ZodError)
      throw new AppError("validation_failed", {}, { detail: "Check the e-mail's title, text and date." });
    throw error;
  }
  if (turn.mode !== "live") throw new AppError("connector_test_write_requires_confirmation");
  if (!deps.mail) throw new AppError("connector_request_failed");
  const own = Address.safeParse(deps.endUser?.attributes?.["email"]);
  const to = email.given ?? (own.success ? own.data : undefined);
  if (!to) throw new AppError("email_recipient_missing");
  call.signal.throwIfAborted();

  const { connection, opened } = await deps.db.withWorkspace(turn.workspaceId, async (r) => {
    const connection = await getIntegration(r, tool.connectionId);
    if (connection.provider !== "email") throw new AppError("not_found");
    return { connection, opened: await openIntegrationSecrets(r, deps.keyring, connection.id) };
  });
  deps.onConnectorConnection?.(tool.name, connection.name);
  const { server, from } = mailSender(connection.name, opened.settings, opened.secrets);
  // The conversation is part of the identity: two customers may be sent the same words.
  const identity = writeIdentity(turn, { ...call, input: [turn.conversationId, to, input] as never });
  const content = email.build({ from: from.email, to, uid: identity.callKey.slice(0, 32), now: deps.now() });

  const claim = await deps.db.withWorkspace(turn.workspaceId, async (r) => {
    const claimed = await claimConnectorWrite(r, identity);
    if (claimed.kind !== "claimed") return claimed;
    // Thrown inside the transaction, so the receipt is undone with it.
    if (!(await emailWithinLimits(r, turn.conversationId)))
      throw new AppError("email_limit_reached", {
        conversation: EMAILS_PER_CONVERSATION,
        workspace: EMAILS_PER_WORKSPACE_DAY,
      });
    await claimAgentEmail(r, { key: identity.callKey, conversationId: turn.conversationId, kind: "customer" });
    return claimed;
  });
  if (claim.kind === "confirmed") return claim.result;
  if (claim.kind === "uncertain") throw new AppError("connector_write_uncertain");
  try {
    const sent = await deps.mail(turn.workspaceId)(server, { from, to: [to], ...content });
    if (sent.accepted === 0) throw new AppError("mail_rejected");
  } catch (error) {
    if (!mailNotSent(error)) throw new AppError("connector_write_uncertain", {}, { cause: error });
    await deps.db.withWorkspace(turn.workspaceId, async (r) => {
      await releaseConnectorWrite(r, identity);
      await releaseAgentEmail(r, identity.callKey);
    });
    if (error instanceof AppError && error.code === "mail_login_rejected")
      await deps.db
        .withWorkspace(turn.workspaceId, (r) =>
          setIntegrationStatus(r, connection.id, connection.revision, "expired", error.title, deps.now()),
        )
        // Someone edited the connection meanwhile: their newer check stands.
        .catch(() => undefined);
    throw error;
  }
  const result = email.result(to);
  await deps.db.withWorkspace(turn.workspaceId, async (r) => {
    await confirmConnectorWrite(r, { ...identity, result });
    await markAgentEmailSent(r, identity.callKey);
  });
  return result;
}

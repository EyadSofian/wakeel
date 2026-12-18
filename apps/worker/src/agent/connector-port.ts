import { createHash } from "node:crypto";
import type { AgentPorts } from "@wakeel/agents";
import {
  type ConnectorSession,
  exchangeSheetsToken,
  type HttpPort,
  prepareConnectorAction,
  refreshZohoToken,
  storedRequest,
} from "@wakeel/connectors";
import { AppError } from "@wakeel/contracts";
import {
  canonicalJson,
  claimConnectorWrite,
  confirmConnectorWrite,
  findConnectorWrite,
  getIntegration,
  openIntegrationSecrets,
  setIntegrationStatus,
} from "@wakeel/db";
import { z } from "zod";
import type { AgentPortDeps, AgentTurnContext } from "./ports";

type ConnectorDeps = Pick<AgentPortDeps, "db" | "egress" | "now"> &
  Required<Pick<AgentPortDeps, "keyring">> &
  Pick<AgentPortDeps, "onConnectorConnection">;

/** Resolves only a workspace-scoped, builder-pinned connection and dispatches through egress. */
export function connectorPort(deps: ConnectorDeps, turn: AgentTurnContext): NonNullable<AgentPorts["connector"]> {
  return {
    async run({ tool, input, idempotencyKey, signal }) {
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
      if (!creds) throw new AppError("connector_request_failed");

      const identity = action.writes
        ? {
            callKey: createHash("sha256")
              .update(canonicalJson([turn.botId, idempotencyKey]))
              .digest("hex"),
            fingerprint: createHash("sha256")
              .update(canonicalJson([tool.connectionId, tool.connector, tool.action, tool.fixed, input]))
              .digest("hex"),
          }
        : undefined;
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

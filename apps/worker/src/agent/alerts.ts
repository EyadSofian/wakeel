import {
  type AlertRow,
  alertMail,
  isArabic,
  type MailPort,
  type MailServer,
  mailNotSent,
  storedRequest,
} from "@wakeel/connectors";
import { AppError, type Json } from "@wakeel/contracts";
import {
  agentAlertFacts,
  agentSpecFor,
  appendAgentEvent,
  claimAgentEmail,
  type Database,
  getConversation,
  getIntegration,
  type Keyring,
  markAgentEmailSent,
  openIntegrationSecrets,
  setIntegrationStatus,
} from "@wakeel/db";
import type { Logger } from "@wakeel/telemetry";
import type { Job, Queue } from "bullmq";

/**
 * ADR-130 §3: e-mails the team when a conversation starts or is handed over. It runs as its own job
 * after the turn, so a slow or broken mail server never holds a reply. The job carries ids only.
 */
export interface StaffAlertJob {
  workspaceId: string;
  conversationId: string;
  turnId: string;
  kind: "new" | "handoff";
}

export const STAFF_ALERT_JOB = "staff-alert";
const ATTEMPTS = 5;

export function staffAlertEnqueuer(queue: Queue): (job: StaffAlertJob) => Promise<void> {
  return async (job) => {
    await queue.add(STAFF_ALERT_JOB, job, {
      jobId: `alert-${job.kind}-${job.turnId}`,
      // Added just before the turn is stored, so a crash in between cannot lose it; the job waits
      // for the stored turn and tries again if it is not there yet.
      delay: 1_000,
      attempts: ATTEMPTS,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
  };
}

export interface StaffAlertDeps {
  db: Database;
  keyring: Keyring;
  mail(workspaceId: string): MailPort;
  now(): Date;
}

const COPY = {
  ar: {
    new: (agent: string) => `محادثة جديدة مع ${agent}`,
    handoff: (agent: string) => `عميل محتاج رد من الفريق (${agent})`,
    name: "الاسم",
    email: "الإيميل",
    phone: "التليفون",
    first: "أول رسالة",
    page: "الصفحة",
    reason: "السبب",
    summary: "الملخص",
    open: "افتح المحادثة",
  },
  en: {
    new: (agent: string) => `New conversation with ${agent}`,
    handoff: (agent: string) => `A customer needs the team (${agent})`,
    name: "Name",
    email: "E-mail",
    phone: "Phone",
    first: "First message",
    page: "Page",
    reason: "Reason",
    summary: "Summary",
    open: "Open the conversation",
  },
} as const;

const text = (value: unknown, max = 1_000) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Only an https link the host's adapter reported is turned into one; anything else is left out. */
function safeLink(value: unknown): string | undefined {
  const url = text(value, 500);
  if (!url || !URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return parsed.protocol === "https:" && !parsed.username ? parsed.href : undefined;
}

/** The connection's server and sender, or an error with a code. */
export function mailSender(name: string, settings: Record<string, unknown>, secrets: Record<string, string>) {
  const creds = storedRequest("email", name, settings, secrets);
  if (creds?.provider !== "email") throw new AppError("connector_request_failed");
  const server: MailServer = {
    host: creds.host,
    port: creds.port,
    username: creds.username,
    password: creds.password,
  };
  return { server, from: { email: creds.fromEmail, ...(creds.fromName ? { name: creds.fromName } : {}) } };
}

export async function sendStaffAlert(
  deps: StaffAlertDeps,
  data: StaffAlertJob,
  options: { lastAttempt: boolean; log: Logger },
): Promise<"sent" | "skipped"> {
  const { workspaceId, conversationId, turnId, kind } = data;
  const tx = <T>(fn: Parameters<typeof deps.db.withWorkspace<T>>[1]) => deps.db.withWorkspace(workspaceId, fn);
  const key = kind === "new" ? `new:${conversationId}` : `handoff:${turnId}`;
  const loaded = await tx(async (t) => {
    const conversation = await getConversation(t, conversationId);
    const spec = await agentSpecFor(t, conversation.botId, conversation.versionId);
    const alerts = spec?.alerts;
    if (conversation.mode !== "live" || !spec || !alerts) return undefined;
    if (!(kind === "new" ? alerts.newConversation : alerts.handoff)) return undefined;
    const facts = await agentAlertFacts(t, conversationId, turnId);
    if (!facts || facts.turnStatus === "running") return "early" as const;
    if (kind === "handoff" && facts.turnStatus !== "handed_off") return undefined;
    if (!(await claimAgentEmail(t, { key, conversationId, kind: "alert" }))) return undefined;
    const connection = await getIntegration(t, alerts.connectionId);
    return {
      spec,
      alerts,
      facts,
      botId: conversation.botId,
      connection,
      opened: await openIntegrationSecrets(t, deps.keyring, connection.id),
    };
  });
  if (loaded === "early") throw new Error("The turn is not stored yet; the alert waits for it.");
  if (!loaded) return "skipped";
  const { spec, alerts, facts, botId, connection, opened } = loaded;

  const message = record(facts.firstMessage["message"]);
  const metadata = record(facts.firstMessage["metadata"]);
  const first = text(message["text"]) ?? text(message["label"]) ?? text(message["caption"]);
  const arabic = spec.language === "ar" || (spec.language !== "en" && isArabic(`${spec.name} ${first ?? ""}`));
  const copy = arabic ? COPY.ar : COPY.en;
  const page = record(metadata["page"]);
  const user = facts.user;
  const name = text(user["name"], 200) ?? text(user["contactName"], 200);
  const rows: AlertRow[] = [
    { label: copy.name, value: name },
    { label: copy.email, value: text(user["email"], 200) ?? text(user["contactEmail"], 200) },
    { label: copy.phone, value: text(user["phone"], 60) ?? text(user["contactPhone"], 60) },
    ...(kind === "handoff"
      ? [
          { label: copy.reason, value: text(facts.handoff["reason"]) },
          { label: copy.summary, value: text(facts.handoff["summary"], 4_000) },
        ]
      : []),
    { label: copy.first, value: first },
    { label: copy.page, value: [text(page["title"], 300), text(page["path"], 500)].filter(Boolean).join("\n") },
  ];
  const link = safeLink(metadata["conversationUrl"]);
  const title = kind === "new" ? copy.new(spec.name) : copy.handoff(spec.name);
  const content = alertMail({
    subject: oneLine(name ? `${title}: ${name}` : title).slice(0, 200),
    rows,
    ...(link ? { link: { label: copy.open, url: link } } : {}),
  });

  const started = deps.now();
  const trace = (ok: boolean, output: Json, error?: AppError) =>
    tx((t) =>
      appendAgentEvent(t, {
        botId,
        conversationId,
        turnId,
        event: {
          type: "tool_finished",
          at: deps.now().toISOString(),
          callId: `alert-${kind}`,
          agent: "main",
          tool: "staff_alert",
          ms: Math.max(0, deps.now().getTime() - started.getTime()),
          ok,
          output: JSON.stringify(output),
          connectionName: connection.name,
          ...(error ? { error: { code: error.code, title: error.title, fix: error.fix } } : {}),
        },
      }),
    ).catch((err: unknown) => options.log.warn({ err, code: "agent_events_write_failed" }, "alert was not traced"));
  try {
    const { server, from } = mailSender(connection.name, opened.settings, opened.secrets);
    await deps.mail(workspaceId)(server, { from, to: alerts.to, ...content });
  } catch (error) {
    const failure = error instanceof AppError ? error : new AppError("connector_request_failed", {}, { cause: error });
    options.log.warn({ turnId, kind, code: failure.code }, "staff alert was not sent");
    // The connections page shows the mailbox as broken, so the builder sees it without a trace.
    if (failure.code === "mail_login_rejected")
      await tx((t) =>
        setIntegrationStatus(t, connection.id, connection.revision, "expired", failure.title, deps.now()),
      ).catch(() => undefined);
    // An alert that may have left is not sent twice; a refused sign-in is not hammered.
    const stop = options.lastAttempt || !mailNotSent(failure) || failure.code === "mail_login_rejected";
    if (!stop) throw failure;
    await trace(false, { alert: kind }, failure);
    return "skipped";
  }
  await tx((t) => markAgentEmailSent(t, key));
  await trace(true, { alert: kind, recipients: alerts.to.length });
  return "sent";
}

export function staffAlertTask(deps: StaffAlertDeps): (job: Job, log: Logger) => Promise<unknown> {
  return (job, log) =>
    sendStaffAlert(deps, job.data as StaffAlertJob, {
      lastAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
      log,
    });
}

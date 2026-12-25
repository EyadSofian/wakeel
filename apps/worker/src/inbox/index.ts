import { driverFor, egressDownload, egressHttp } from "@wakeel/channels";
import type { InboxEvent } from "@wakeel/contracts";
import { fireReminder } from "@wakeel/crm/store";
import type { Database, Keyring, ObjectStore } from "@wakeel/db";
import { applyBatch, dispatchOutbound, type MediaDeps, processMedia, releaseThread } from "@wakeel/inbox/pipeline";
import {
  consumeAgentOutput,
  finishReceipt,
  getChannelRow,
  leaseReceipt,
  openChannelSecrets,
  wakeThread,
} from "@wakeel/inbox/store";
import type { Logger } from "@wakeel/telemetry";
import type { Job, Queue } from "bullmq";
import type { Processor } from "../workers";

/**
 * The `inbox` queue (ADR-114): webhook bodies in, agent replies turned into messages, sends out, and
 * a sweep that finds whatever a lost job or a restart left behind. Postgres holds the truth; these
 * jobs only wake workers, so a job that runs twice or not at all is repaired by the next sweep.
 */

export type InboxJob =
  | { kind: "receipt"; workspaceId: string; receiptId: string }
  | { kind: "agent-output"; workspaceId: string; threadId: string }
  | { kind: "outbound"; workspaceId: string; outboundId: string }
  | { kind: "wake"; workspaceId: string; cycleId: string }
  /** A customer's file to fetch, store and read (ADR-133). */
  | { kind: "media"; workspaceId: string; attachmentId: string }
  /** Messages held for a file that never finished. */
  | { kind: "hold-release"; workspaceId: string; threadId: string }
  | { kind: "task-reminder"; workspaceId: string; taskId: string };

export interface InboxDeps {
  db: Database;
  logger: Logger;
  keyring: Keyring;
  egressUrl: string;
  egressToken: string;
  owner: string;
  objectStore: ObjectStore;
  /** Reads a picture or a recording for a waiting agent. */
  understand: MediaDeps["understand"];
  /** Redis PUBLISH of a realtime event (ids only, ADR-114 §6). */
  publish: (workspaceId: string, event: InboxEvent) => Promise<void>;
  enqueueTurn: (conversationId: string) => Promise<void>;
  add: (job: InboxJob, delayMs?: number) => Promise<void>;
  now?: () => Date;
}

export const inboxEventsChannel = (workspaceId: string) => `ws:${workspaceId}:inbox`;

/** Adds jobs to the inbox queue; the job id makes a repeat of the same work one job. */
export function inboxEnqueuer(queue: Queue): (job: InboxJob, delayMs?: number) => Promise<void> {
  return async (job, delayMs) => {
    const id =
      job.kind === "receipt"
        ? `receipt:${job.receiptId}`
        : job.kind === "agent-output"
          ? `agent-output:${job.threadId}`
          : job.kind === "outbound"
            ? `outbound:${job.outboundId}`
            : job.kind === "wake"
              ? `wake:${job.cycleId}`
              : job.kind === "media"
                ? `media:${job.attachmentId}`
                : job.kind === "hold-release"
                  ? `hold-release:${job.threadId}`
                  : `task-reminder:${job.taskId}`;
    await queue.add(job.kind, job, {
      jobId: delayMs ? `${id}:${Date.now()}` : id,
      ...(delayMs ? { delay: delayMs } : {}),
      removeOnComplete: true,
      removeOnFail: 100,
    });
  };
}

const publishAll = (deps: InboxDeps, workspaceId: string, events: InboxEvent[]) =>
  Promise.all(
    events.map((e) =>
      deps.publish(workspaceId, e).catch((err: unknown) => deps.logger.warn({ err }, "inbox event not published")),
    ),
  );

async function processReceipt(deps: InboxDeps, workspaceId: string, receiptId: string): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const receipt = await deps.db.withWorkspace(workspaceId, (tx) => leaseReceipt(tx, receiptId, now));
  if (!receipt) return;
  const fail = (code: string) =>
    deps.db.withWorkspace(workspaceId, (tx) => finishReceipt(tx, receiptId, { ok: false, code }, now));
  try {
    const channel = await deps.db.withWorkspace(workspaceId, (tx) => getChannelRow(tx, receipt.channelId));
    const driver = driverFor(channel.kind as never);
    if (!driver) return void (await fail("no_driver"));
    const secrets = await deps.db.withWorkspace(workspaceId, (tx) => openChannelSecrets(tx, deps.keyring, channel));
    const batch = driver.parse(
      { method: "POST", rawBody: receipt.body, headers: {}, query: { channelId: channel.id } },
      { secrets, settings: channel.settings as Record<string, never> },
    );
    const applied = await applyBatch(deps.db, {
      workspaceId,
      channelId: channel.id,
      kind: channel.kind as never,
      batch,
      now,
      ...(typeof (channel.settings as Record<string, unknown>)["defaultCountryCode"] === "string"
        ? { defaultCountryCode: (channel.settings as Record<string, string>)["defaultCountryCode"] as string }
        : {}),
      onError: (err) => deps.logger.error({ err, receiptId }, "a message in a webhook body failed"),
    });
    for (const conversationId of applied.turns) await deps.enqueueTurn(conversationId);
    for (const attachmentId of applied.media) await deps.add({ kind: "media", workspaceId, attachmentId });
    await publishAll(deps, workspaceId, applied.events);
    await deps.db.withWorkspace(workspaceId, (tx) =>
      applied.failed > 0
        ? finishReceipt(tx, receiptId, { ok: false, code: "message_failed" }, now)
        : finishReceipt(tx, receiptId, { ok: true }, now),
    );
  } catch (err) {
    deps.logger.error({ err, receiptId }, "receipt processing failed");
    await fail("processing_failed");
  }
}

async function processAgentOutput(deps: InboxDeps, workspaceId: string, threadId: string): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const out = await deps.db.withWorkspace(workspaceId, (tx) => consumeAgentOutput(tx, threadId, now));
  for (const outboundId of out.outbound) await deps.add({ kind: "outbound", workspaceId, outboundId });
  const events: InboxEvent[] = out.messageIds.length
    ? [{ type: "message.created", threadId: threadId as InboxEvent["threadId"] }]
    : [];
  if (out.handedOff) events.push({ type: "thread.updated", threadId: threadId as InboxEvent["threadId"] });
  await publishAll(deps, workspaceId, events);
}

async function processOutbound(deps: InboxDeps, workspaceId: string, outboundId: string): Promise<void> {
  const report = await dispatchOutbound(
    {
      db: deps.db,
      keyring: deps.keyring,
      http: (ws) => egressHttp({ egressUrl: deps.egressUrl, egressToken: deps.egressToken, workspaceId: ws }),
      now: deps.now ?? (() => new Date()),
      owner: deps.owner,
      objectStore: deps.objectStore,
    },
    workspaceId,
    outboundId,
  );
  if (report.outcome === "retry_later") {
    // The row says when; the sweep also finds it, this just makes the first retry prompt.
    await deps.add({ kind: "outbound", workspaceId, outboundId }, 5_000);
  }
  await publishAll(deps, workspaceId, report.events);
}

async function processFile(deps: InboxDeps, workspaceId: string, attachmentId: string): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const egress = (ws: string) => ({ egressUrl: deps.egressUrl, egressToken: deps.egressToken, workspaceId: ws });
  const report = await processMedia(
    {
      db: deps.db,
      keyring: deps.keyring,
      objectStore: deps.objectStore,
      http: (ws) => egressHttp(egress(ws)),
      download: (ws) => egressDownload(egress(ws)),
      understand: deps.understand,
      now,
      log: (message, fields) => deps.logger.warn(fields, message),
    },
    workspaceId,
    attachmentId,
  );
  if (report.retryAt)
    await deps.add(
      { kind: "media", workspaceId, attachmentId },
      Math.max(1, report.retryAt.getTime() - now().getTime()),
    );
  for (const conversationId of report.turns) await deps.enqueueTurn(conversationId);
  await publishAll(deps, workspaceId, report.events);
}

async function processHold(deps: InboxDeps, workspaceId: string, threadId: string): Promise<void> {
  const released = await releaseThread({ db: deps.db, now: deps.now ?? (() => new Date()) }, workspaceId, threadId);
  for (const conversationId of released.turns) await deps.enqueueTurn(conversationId);
  await publishAll(deps, workspaceId, released.events);
}

async function processWake(deps: InboxDeps, workspaceId: string, cycleId: string): Promise<void> {
  const woke = await deps.db.withWorkspace(workspaceId, (tx) => wakeThread(tx, cycleId));
  if (woke) deps.logger.debug({ cycleId }, "snoozed conversation woke");
}

/**
 * Marks a task's reminder fired once. The Studio shows a reminding task from its times alone; the
 * flag only makes the worker's pass idempotent, so a duplicate or late job is a no-op.
 */
async function processTaskReminder(deps: InboxDeps, workspaceId: string, taskId: string): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  const task = await deps.db.withWorkspace(workspaceId, (tx) => fireReminder(tx, taskId, now));
  if (task) deps.logger.debug({ taskId }, "task reminder fired");
}

/** Finds what is due and enqueues it. Runs every second; every enqueue is de-duplicated by id. */
export async function sweepInbox(deps: InboxDeps): Promise<number> {
  const [receipts, outbound, threads, snoozes, reminders, media, holds] = await Promise.all([
    deps.db.lookup.inboxReceiptsDue(50),
    deps.db.lookup.inboxOutboundDue(50),
    deps.db.lookup.inboxThreadsWithAgentOutput(50),
    deps.db.lookup.inboxSnoozesDue(50),
    deps.db.lookup.crmTaskRemindersDue(50),
    deps.db.lookup.inboxMediaDue(50),
    deps.db.lookup.inboxHoldsDue(50),
  ]);
  for (const r of receipts) await deps.add({ kind: "receipt", ...r });
  for (const o of outbound) await deps.add({ kind: "outbound", ...o });
  for (const t of threads) await deps.add({ kind: "agent-output", ...t });
  for (const s of snoozes) await deps.add({ kind: "wake", ...s });
  for (const r of reminders) await deps.add({ kind: "task-reminder", ...r });
  for (const m of media) await deps.add({ kind: "media", ...m });
  for (const h of holds) await deps.add({ kind: "hold-release", ...h });
  return [receipts, outbound, threads, snoozes, reminders, media, holds].reduce((n, due) => n + due.length, 0);
}

export function inboxProcessor(deps: InboxDeps): Processor {
  return async (job: Job) => {
    if (job.name === "sweep") return sweepInbox(deps);
    const data = job.data as InboxJob;
    switch (data.kind) {
      case "receipt":
        return processReceipt(deps, data.workspaceId, data.receiptId);
      case "agent-output":
        return processAgentOutput(deps, data.workspaceId, data.threadId);
      case "outbound":
        return processOutbound(deps, data.workspaceId, data.outboundId);
      case "wake":
        return processWake(deps, data.workspaceId, data.cycleId);
      case "media":
        return processFile(deps, data.workspaceId, data.attachmentId);
      case "hold-release":
        return processHold(deps, data.workspaceId, data.threadId);
      case "task-reminder":
        return processTaskReminder(deps, data.workspaceId, data.taskId);
    }
  };
}

/** After an agent's turn finishes, wake the thread it answers without waiting for the sweep. */
export function inboxTurnFollowUp(deps: Pick<InboxDeps, "db" | "add" | "logger">) {
  return async (job: Job): Promise<void> => {
    const { conversationId } = job.data as { conversationId: string };
    const thread = await deps.db.lookup.inboxThreadOfAgentConversation(conversationId);
    if (thread) await deps.add({ kind: "agent-output", ...thread });
  };
}

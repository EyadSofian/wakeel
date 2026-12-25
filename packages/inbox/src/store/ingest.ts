import { type InboxMessageKind, type Json, newId } from "@wakeel/contracts";
import {
  channelIdentities,
  inboxAttachments,
  inboxMessages,
  inboxThreads,
  memberships,
  type Tx,
  threadCycles,
} from "@wakeel/db";
import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { consentKeyword } from "../consent";
import { type CycleState, onInbound, openCycle } from "../cycle";
import { normalisePhone } from "../phone";
import { contactSearchText, previewText } from "../search";
import { getChannelRow, recordChannelReceived } from "./channels";
import { findContactByEmail, findContactByPhone, setConsent } from "./contacts";
import { recordOwnership, stateColumns, toState } from "./cycles";
import { workspaceNow } from "./ids";
import { ticketFollows } from "./ticket-sync";

/**
 * An inbound customer message, from any channel, into the inbox (ADR-113, ADR-114 §2). One
 * transaction: identity, thread (locked), cycle, message. A replayed provider message is a no-op
 * that reports the message already stored.
 */

export interface InboundCustomer {
  externalId: string;
  bsuid?: string;
  phone?: string;
  username?: string;
  email?: string;
  name?: string;
}

export interface InboundMessageInput {
  providerMessageId?: string;
  kind: InboxMessageKind;
  body: string | null;
  payload?: Record<string, Json>;
  replyToProviderId?: string;
  /** The provider's timestamp; the window counts from it, but never from the future. */
  sentAt: Date;
  attachments?: { fileName?: string; mimeType: string; sizeBytes?: number; providerMediaId?: string }[];
}

export interface InboundResult {
  duplicate: boolean;
  threadId: string;
  cycleId: string;
  messageId: string;
  seq: number;
  openedCycle: boolean;
  identityId: string;
  contactId: string | null;
  cycle: CycleState;
  /** The agent should answer this message (the handler is `ai`, not paused, and the channel has one). */
  forwardToAgent: boolean;
  optedOut: boolean;
}

export async function recordInbound(
  tx: Tx,
  input: {
    channelId: string;
    from: InboundCustomer;
    message: InboundMessageInput;
    now: Date;
    defaultCountryCode?: string;
  },
): Promise<InboundResult> {
  const channel = await getChannelRow(tx, input.channelId);
  const phone = input.from.phone ? normalisePhone(input.from.phone, input.defaultCountryCode) : null;

  await tx
    .insert(channelIdentities)
    .values({
      id: newId("cid"),
      workspaceId: workspaceNow,
      channelId: channel.id,
      externalId: input.from.externalId,
      bsuid: input.from.bsuid ?? null,
      phoneE164: phone,
      username: input.from.username ?? null,
      email: input.from.email?.toLowerCase() ?? null,
      displayName: input.from.name?.slice(0, 200) ?? null,
      searchText: contactSearchText({
        displayName: [input.from.name, input.from.username, input.from.externalId].filter(Boolean).join(" "),
        phone,
        email: input.from.email ?? null,
      }),
    })
    .onConflictDoNothing({ target: [channelIdentities.channelId, channelIdentities.externalId] });
  const [found] = await tx
    .select()
    .from(channelIdentities)
    .where(and(eq(channelIdentities.channelId, channel.id), eq(channelIdentities.externalId, input.from.externalId)));
  if (!found) throw new Error("the identity was neither inserted nor found");

  // Fill what the provider now tells us; never erase what we already know.
  const identityPatch = {
    ...(input.from.bsuid && !found.bsuid ? { bsuid: input.from.bsuid } : {}),
    ...(phone && !found.phoneE164 ? { phoneE164: phone } : {}),
    ...(input.from.username && !found.username ? { username: input.from.username } : {}),
    ...(input.from.email && !found.email ? { email: input.from.email.toLowerCase() } : {}),
    ...(input.from.name && !found.displayName ? { displayName: input.from.name.slice(0, 200) } : {}),
  };
  let identity = found;
  // Match a contact only on a number or address the provider supplied, never on a name (ADR-113 §5).
  let contactId = found.contactId;
  if (contactId === null) {
    const e164 = phone ?? found.phoneE164;
    const email = input.from.email ?? found.email;
    const match =
      (e164 ? await findContactByPhone(tx, e164) : undefined) ??
      (email ? await findContactByEmail(tx, email) : undefined);
    if (match) contactId = match.id;
  }
  if (Object.keys(identityPatch).length > 0 || contactId !== found.contactId) {
    const merged = { ...found, ...identityPatch };
    const [updated] = await tx
      .update(channelIdentities)
      .set({
        ...identityPatch,
        ...(contactId ? { contactId } : {}),
        searchText: contactSearchText({
          displayName: [merged.displayName, merged.username, merged.externalId].filter(Boolean).join(" "),
          phone: merged.phoneE164,
          email: merged.email,
        }),
        updatedAt: sql`now()`,
      })
      .where(eq(channelIdentities.id, found.id))
      .returning();
    if (updated) identity = updated;
  }

  await tx
    .insert(inboxThreads)
    .values({ id: newId("thr"), workspaceId: workspaceNow, channelId: channel.id, identityId: identity.id })
    .onConflictDoNothing({ target: [inboxThreads.channelId, inboxThreads.identityId] });
  const [thread] = await tx
    .select()
    .from(inboxThreads)
    .where(and(eq(inboxThreads.channelId, channel.id), eq(inboxThreads.identityId, identity.id)))
    .for("update");
  if (!thread) throw new Error("the thread was neither inserted nor found");

  const hasAgent = channel.botId !== null && channel.bridgeConnectionId !== null && channel.status === "active";

  if (input.message.providerMessageId) {
    const [dup] = await tx
      .select({ id: inboxMessages.id, seq: inboxMessages.seq, cycleId: inboxMessages.cycleId })
      .from(inboxMessages)
      .where(
        and(
          eq(inboxMessages.channelId, channel.id),
          eq(inboxMessages.providerMessageId, input.message.providerMessageId),
        ),
      );
    if (dup) {
      const [cycle] = dup.cycleId
        ? await tx.select().from(threadCycles).where(eq(threadCycles.id, dup.cycleId))
        : [undefined];
      return {
        duplicate: true,
        threadId: thread.id,
        cycleId: dup.cycleId ?? "",
        messageId: dup.id,
        seq: dup.seq,
        openedCycle: false,
        identityId: identity.id,
        contactId,
        cycle: cycle
          ? toState(cycle)
          : {
              status: "resolved",
              handler: "unassigned",
              ownerId: null,
              aiPaused: false,
              snoozedUntil: null,
              snoozeUntilReply: false,
            },
        forwardToAgent: false,
        optedOut: false,
      };
    }
  }

  let [live] = await tx
    .select()
    .from(threadCycles)
    .where(and(eq(threadCycles.threadId, thread.id), ne(threadCycles.status, "resolved")))
    .for("update");
  let opened = false;
  let state: CycleState;
  if (live) {
    const before = toState(live);
    state = onInbound(before);
    if (state !== before) {
      await tx
        .update(threadCycles)
        .set({ ...stateColumns(state), updatedAt: sql`now()` })
        .where(eq(threadCycles.id, live.id));
      await ticketFollows(tx, thread.id, state, null, { actor: null, at: input.now });
    }
  } else {
    // A returning customer goes back to the last owner while that person is still a member.
    const [last] = await tx
      .select({ owner: threadCycles.ownerMemberId })
      .from(threadCycles)
      .where(and(eq(threadCycles.threadId, thread.id), isNotNull(threadCycles.ownerMemberId)))
      .orderBy(desc(threadCycles.openedAt))
      .limit(1);
    let sticky: string | null = null;
    if (last?.owner) {
      const [m] = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.id, last.owner));
      sticky = m?.id ?? null;
    }
    const open = openCycle({ hasAgent, stickyOwnerId: sticky });
    if (!open.ok) throw new Error(`a new cycle was refused: ${open.code}`);
    state = open.cycle;
    const [row] = await tx
      .insert(threadCycles)
      .values({
        id: newId("cyc"),
        workspaceId: workspaceNow,
        threadId: thread.id,
        ...stateColumns(state),
        openedAt: input.now,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    live = row;
    opened = true;
    await recordOwnership(tx, row.id, open.change, null);
    await ticketFollows(tx, thread.id, state, open.change, { actor: null, at: input.now });
  }

  const seq = thread.nextSeq;
  const messageId = newId("imsg");
  const replyTo = input.message.replyToProviderId
    ? ((
        await tx
          .select({ id: inboxMessages.id })
          .from(inboxMessages)
          .where(
            and(
              eq(inboxMessages.channelId, channel.id),
              eq(inboxMessages.providerMessageId, input.message.replyToProviderId),
            ),
          )
      )[0]?.id ?? null)
    : null;
  const sentAt = input.message.sentAt > input.now ? input.now : input.message.sentAt;
  await tx.insert(inboxMessages).values({
    id: messageId,
    workspaceId: workspaceNow,
    threadId: thread.id,
    channelId: channel.id,
    cycleId: live.id,
    seq,
    direction: "inbound",
    authorType: "customer",
    kind: input.message.kind,
    body: input.message.body,
    replyToId: replyTo,
    providerMessageId: input.message.providerMessageId ?? null,
    payload: input.message.payload ?? {},
    createdAt: sentAt,
  });
  for (const a of input.message.attachments ?? []) {
    await tx.insert(inboxAttachments).values({
      id: newId("iatt"),
      workspaceId: workspaceNow,
      messageId,
      fileName: a.fileName ?? null,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes ?? null,
      providerMediaId: a.providerMediaId ?? null,
    });
  }
  await tx
    .update(inboxThreads)
    .set({
      nextSeq: seq + 1,
      lastMessageAt: input.now,
      lastInboundAt: sentAt,
      lastDirection: "inbound",
      preview: previewText(input.message.body) ?? `[${input.message.kind}]`,
      updatedAt: sql`now()`,
    })
    .where(eq(inboxThreads.id, thread.id));

  const keyword = input.message.kind === "text" ? consentKeyword(input.message.body) : null;
  if (keyword && contactId)
    await setConsent(tx, contactId, channel.kind, keyword === "opt_out" ? "opted_out" : "granted");
  await recordChannelReceived(tx, channel.id, input.now);

  return {
    duplicate: false,
    threadId: thread.id,
    cycleId: live.id,
    messageId,
    seq,
    openedCycle: opened,
    identityId: identity.id,
    contactId,
    cycle: state,
    forwardToAgent: hasAgent && state.handler === "ai" && !state.aiPaused && keyword !== "opt_out",
    optedOut: keyword === "opt_out",
  };
}

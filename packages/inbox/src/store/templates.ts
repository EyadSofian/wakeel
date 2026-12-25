import {
  AppError,
  type ChannelKind,
  type ChannelTemplate,
  newId,
  type SendTemplateRequest,
  TemplateVariable,
} from "@wakeel/contracts";
import { contacts, messageTemplates, type Tx } from "@wakeel/db";
import { and, asc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { CAPABILITIES } from "../capabilities";
import { fillTemplate, type TemplateFields } from "../templates";
import { getChannelRow } from "./channels";
import { workspaceNow } from "./ids";
import { beginReply, lockThread, queueReply, type ReplyResult, replayOf } from "./ops";

/** WhatsApp templates: what the last sync found, and sending one (ADR-133 §4). */

const Variables = z.array(TemplateVariable);
const Buttons = z.array(z.string());

const toTemplate = (row: typeof messageTemplates.$inferSelect): ChannelTemplate => ({
  id: row.id as ChannelTemplate["id"],
  channelId: row.channelId as ChannelTemplate["channelId"],
  name: row.name,
  language: row.language,
  category: row.category as ChannelTemplate["category"],
  status: row.status,
  header: row.header,
  body: row.body,
  footer: row.footer,
  buttons: Buttons.parse(row.buttons),
  variables: Variables.parse(row.variables),
  unsupported: row.unsupported as ChannelTemplate["unsupported"],
  syncedAt: row.syncedAt.toISOString(),
});

export async function listChannelTemplates(tx: Tx, channelId: string): Promise<ChannelTemplate[]> {
  await getChannelRow(tx, channelId);
  const rows = await tx
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.channelId, channelId))
    .orderBy(asc(messageTemplates.name), asc(messageTemplates.language));
  return rows.map(toTemplate);
}

/** Makes the stored templates the ones the provider just listed: updated in place, the rest removed. */
export async function saveTemplates(
  tx: Tx,
  channelId: string,
  found: readonly TemplateFields[],
  now: Date,
): Promise<void> {
  for (const t of found) {
    const values = {
      ...t,
      variables: Variables.parse(t.variables),
      buttons: Buttons.parse(t.buttons),
      syncedAt: now,
    };
    await tx
      .insert(messageTemplates)
      .values({ id: newId("tmpl"), workspaceId: workspaceNow, channelId, ...values })
      .onConflictDoUpdate({
        target: [messageTemplates.channelId, messageTemplates.name, messageTemplates.language],
        set: values,
      });
  }
  await tx
    .delete(messageTemplates)
    .where(and(eq(messageTemplates.channelId, channelId), lt(messageTemplates.syncedAt, now)));
}

/** A member sends an approved template. It may go through a closed window; nothing else may. */
export async function sendTemplate(
  tx: Tx,
  input: { threadId: string; membershipId: string; request: SendTemplateRequest; now: Date },
): Promise<ReplyResult> {
  const locked = await lockThread(tx, input.threadId);
  const { channel } = locked;
  const again = await replayOf(tx, input.threadId, input.request.clientKey);
  if (again) return again;
  if (channel.status !== "active") throw new AppError("channel_not_active");
  const [row] = await tx
    .select()
    .from(messageTemplates)
    .where(and(eq(messageTemplates.id, input.request.templateId), eq(messageTemplates.channelId, channel.id)));
  if (!row) throw new AppError("not_found");
  const template = toTemplate(row);
  if (!CAPABILITIES[channel.kind as ChannelKind].templates || template.status !== "approved" || template.unsupported) {
    throw new AppError("template_not_sendable");
  }
  if (template.category === "marketing" && locked.contactId) {
    const [contact] = await tx
      .select({ consent: contacts.consent })
      .from(contacts)
      .where(eq(contacts.id, locked.contactId));
    if ((contact?.consent as Record<string, string> | undefined)?.[channel.kind] === "opted_out") {
      throw new AppError("contact_opted_out");
    }
  }
  const filled = fillTemplate(template, input.request.values);
  if (!filled.ok) {
    throw new AppError(
      "validation_failed",
      {},
      {
        errors: filled.missing.map((key) => ({
          path: `values.${key}`,
          code: "required",
          message: "Fill in this value",
        })),
      },
    );
  }
  const cycleId = await beginReply(tx, locked, input.membershipId, input.now);
  return queueReply(tx, locked, {
    cycleId,
    membershipId: input.membershipId,
    clientKey: input.request.clientKey,
    now: input.now,
    parts: [
      {
        kind: "template",
        body: filled.text,
        payload: {
          template: {
            name: template.name,
            language: template.language,
            params: filled.params,
            ...(row.named ? { names: template.variables.map((v) => v.key) } : {}),
          },
        },
      },
    ],
  });
}

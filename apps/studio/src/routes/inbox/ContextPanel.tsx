import { Link } from "@tanstack/react-router";
import type { ThreadDetail } from "@wakeel/contracts/browser";
import { Button, Monogram } from "@wakeel/ui";
import { Handshake, ListChecks, Mail, Phone } from "lucide-react";
import { useMemo, useState } from "react";
import { useMe, useThread } from "../../api/inbox";
import { useLocale, useT } from "../../i18n";
import { CreateDealDialog } from "../crm/CreateDealDialog";
import { CreateTaskDialog } from "../crm/CreateTaskDialog";
import { ThreadTicket } from "../tickets/ThreadTicket";
import { ChannelMark } from "./ChannelMark";
import { HANDLER_LABEL, KIND_LABEL } from "./model";

/**
 * The right-hand side of the Inbox (ADR-113 §6): who the customer is, how they reached us, who has
 * the conversation and what happened in earlier ones. Read-only; the actions live in the thread.
 */
export function ContextPanel({ workspaceId, threadId }: { workspaceId: string; threadId: string }) {
  const t = useT();
  const detail = useThread(workspaceId, threadId);
  if (!detail.data) return <aside className="wk-inbox__context" aria-label={t("inbox.context.title")} />;
  return <Loaded workspaceId={workspaceId} data={detail.data} />;
}

function Loaded({ workspaceId, data }: { workspaceId: string; data: ThreadDetail }) {
  const t = useT();
  const { locale } = useLocale();
  const me = useMe(workspaceId);
  const [dealing, setDealing] = useState(false);
  const [tasking, setTasking] = useState(false);
  const [createdDeal, setCreatedDeal] = useState<string | undefined>();
  const { thread, contact } = data;
  const owner = me.members.find((m) => m.id === thread.ownerMembershipId);
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const windowText =
    thread.windowState === "none"
      ? t("inbox.context.windowNone")
      : thread.windowState === "open"
        ? t("inbox.context.windowOpen")
        : thread.windowState === "tag"
          ? t("inbox.context.windowTag")
          : t("inbox.context.windowClosed");
  return (
    <aside className="wk-inbox__context wk-contact" aria-label={t("inbox.context.title")}>
      <header className="wk-contact__head">
        <Monogram name={contact?.displayName ?? thread.displayName} shape="round" />
        <div className="wk-contact__who">
          <h3 className="wk-contact__name">
            <bdi dir="auto">{contact?.displayName ?? thread.displayName}</bdi>
          </h3>
          <p className="wk-contact__sub">
            <ChannelMark kind={thread.channelKind} size="sm" />
            {t(KIND_LABEL[thread.channelKind])}
          </p>
        </div>
      </header>

      <section className="wk-contact__section" aria-labelledby="ctx-contact">
        <h4 id="ctx-contact" className="wk-contact__heading">
          {t("inbox.context.contact")}
        </h4>
        {contact ? (
          <dl className="wk-props">
            <dt>{t("inbox.context.phone")}</dt>
            <dd>
              {contact.phoneE164 ? (
                <span className="wk-props__value">
                  <Phone aria-hidden="true" />
                  <bdi dir="ltr">{contact.phoneE164}</bdi>
                </span>
              ) : (
                <span className="wk-props__empty">—</span>
              )}
            </dd>
            <dt>{t("inbox.context.email")}</dt>
            <dd>
              {contact.email ? (
                <span className="wk-props__value">
                  <Mail aria-hidden="true" />
                  <bdi dir="ltr" className="truncate">
                    {contact.email}
                  </bdi>
                </span>
              ) : (
                <span className="wk-props__empty">—</span>
              )}
            </dd>
          </dl>
        ) : (
          <p className="wk-props__empty">{t("inbox.context.noContact")}</p>
        )}
      </section>

      <section className="wk-contact__section" aria-labelledby="ctx-conversation">
        <h4 id="ctx-conversation" className="wk-contact__heading">
          {t("inbox.context.conversation")}
        </h4>
        <dl className="wk-props">
          <dt>{t("inbox.context.channel")}</dt>
          <dd>
            <bdi dir="auto" className="truncate">
              {thread.channelName}
            </bdi>
          </dd>
          <dt>{t("inbox.context.owner")}</dt>
          <dd>
            <span className="wk-props__value">
              <span
                className="wk-handler"
                data-handler={thread.handler === "ai" ? "ai" : thread.handler === "member" ? "person" : "waiting"}
              >
                {t(HANDLER_LABEL[thread.handler])}
              </span>
              {owner ? (
                <bdi dir="auto" className="truncate">
                  {owner.name ?? owner.id}
                </bdi>
              ) : null}
            </span>
          </dd>
          <dt>{t("inbox.context.window")}</dt>
          <dd>{windowText}</dd>
        </dl>
        {data.agent ? (
          <Link
            to="/w/$workspaceId/b/$botId/runs"
            params={{ workspaceId, botId: data.agent.botId }}
            search={{ conversation: data.agent.conversationId }}
            className="text-small text-accent-text"
          >
            {t("inbox.context.openAgent")}
          </Link>
        ) : null}
      </section>

      <ThreadTicket key={thread.id} workspaceId={workspaceId} threadId={thread.id} ticket={data.ticket} />

      <section className="wk-contact__section" aria-labelledby="ctx-crm">
        <h4 id="ctx-crm" className="wk-contact__heading">
          {t("inbox.context.crm")}
        </h4>
        <div className="wk-contact__actions">
          {contact ? (
            <Button
              size="compact"
              icon={<Handshake className="size-icon" aria-hidden="true" />}
              onClick={() => setDealing(true)}
            >
              {t("inbox.context.newDeal")}
            </Button>
          ) : null}
          <Button
            size="compact"
            icon={<ListChecks className="size-icon" aria-hidden="true" />}
            onClick={() => setTasking(true)}
          >
            {t("inbox.context.newTask")}
          </Button>
        </div>
        {createdDeal ? (
          <Link
            to="/w/$workspaceId/deals"
            params={{ workspaceId }}
            search={{ deal: createdDeal }}
            className="text-small text-accent-text"
          >
            {t("inbox.context.openDeal")}
          </Link>
        ) : null}
      </section>

      {data.cycles.length > 1 ? (
        <section className="wk-contact__section" aria-labelledby="ctx-history">
          <h4 id="ctx-history" className="wk-contact__heading">
            {t("inbox.context.history")}
          </h4>
          <ul className="wk-contact__history">
            {data.cycles.slice(1).map((c) => (
              <li key={c.id}>
                <span className="wk-contact__history-title">
                  {c.closingCategory ? t(`inbox.category.${c.closingCategory}`) : t("inbox.status.resolved")}
                </span>
                <span className="wk-contact__history-date">{when.format(new Date(c.openedAt))}</span>
                {c.closingSummary ? (
                  <bdi dir="auto" className="wk-contact__history-text">
                    {c.closingSummary}
                  </bdi>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {contact ? (
        <CreateDealDialog
          workspaceId={workspaceId}
          open={dealing}
          contactId={contact.id}
          threadId={thread.id}
          title={contact.displayName}
          onClose={() => setDealing(false)}
          onCreated={(deal) => setCreatedDeal(deal)}
        />
      ) : null}
      <CreateTaskDialog
        workspaceId={workspaceId}
        open={tasking}
        {...(contact ? { contactId: contact.id } : {})}
        threadId={thread.id}
        onClose={() => setTasking(false)}
      />
    </aside>
  );
}

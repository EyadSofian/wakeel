import { Link } from "@tanstack/react-router";
import type { ThreadDetail } from "@wakeel/contracts/browser";
import { Button, Monogram } from "@wakeel/ui";
import { Handshake, ListChecks, Mail, Phone } from "lucide-react";
import { useMemo, useState } from "react";
import { useMe, useThread } from "../../api/inbox";
import { useLocale, useT } from "../../i18n";
import { CreateDealDialog } from "../crm/CreateDealDialog";
import { CreateTaskDialog } from "../crm/CreateTaskDialog";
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
    <aside className="wk-inbox__context" aria-label={t("inbox.context.title")}>
      <section className="flex flex-col items-center gap-4 text-center">
        <Monogram name={thread.displayName} shape="round" />
        <h3 className="text-title text-primary">
          <bdi dir="auto">{contact?.displayName ?? thread.displayName}</bdi>
        </h3>
        {contact ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-small text-secondary">
            {contact.phoneE164 ? (
              <li className="flex items-center justify-center gap-4">
                <Phone className="size-icon" aria-hidden="true" />
                <bdi dir="ltr">{contact.phoneE164}</bdi>
              </li>
            ) : null}
            {contact.email ? (
              <li className="flex items-center justify-center gap-4">
                <Mail className="size-icon" aria-hidden="true" />
                <bdi dir="ltr">{contact.email}</bdi>
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="text-small text-secondary">{t("inbox.context.noContact")}</p>
        )}
      </section>

      <section className="flex flex-wrap justify-center gap-4" aria-label={t("inbox.context.crm")}>
        {contact ? (
          <Button icon={<Handshake className="size-icon" aria-hidden="true" />} onClick={() => setDealing(true)}>
            {t("inbox.context.newDeal")}
          </Button>
        ) : null}
        <Button icon={<ListChecks className="size-icon" aria-hidden="true" />} onClick={() => setTasking(true)}>
          {t("inbox.context.newTask")}
        </Button>
      </section>

      <dl className="m-0 flex flex-col gap-5 text-small">
        <div className="flex flex-col gap-2">
          <dt className="text-secondary">{t("inbox.context.channel")}</dt>
          <dd className="m-0 flex items-center gap-4 text-primary">
            <ChannelMark kind={thread.channelKind} size="sm" />
            <span>
              {t(KIND_LABEL[thread.channelKind])} · <bdi dir="auto">{thread.channelName}</bdi>
            </span>
          </dd>
        </div>
        <div className="flex flex-col gap-2">
          <dt className="text-secondary">{t("inbox.context.owner")}</dt>
          <dd className="m-0 text-primary">
            <span
              className="wk-handler"
              data-handler={thread.handler === "ai" ? "ai" : thread.handler === "member" ? "person" : "waiting"}
            >
              {t(HANDLER_LABEL[thread.handler])}
            </span>
            {owner ? (
              <span className="ms-4">
                <bdi dir="auto">{owner.name ?? owner.id}</bdi>
              </span>
            ) : null}
          </dd>
        </div>
        <div className="flex flex-col gap-2">
          <dt className="text-secondary">{t("inbox.context.window")}</dt>
          <dd className="m-0 text-primary">{windowText}</dd>
        </div>
      </dl>

      {data.cycles.length > 1 ? (
        <section className="flex flex-col gap-4">
          <h4 className="text-small text-secondary">{t("inbox.context.history")}</h4>
          <ul className="m-0 flex list-none flex-col gap-4 p-0 text-small">
            {data.cycles.slice(1).map((c) => (
              <li key={c.id} className="flex flex-col rounded-md border border-hairline p-4">
                <span className="text-primary">
                  {c.closingCategory ? t(`inbox.category.${c.closingCategory}`) : t("inbox.status.resolved")}
                </span>
                <span className="text-secondary">
                  {t("inbox.context.openedOn", { date: when.format(new Date(c.openedAt)) })}
                </span>
                {c.closingSummary ? (
                  <span className="text-secondary">
                    <bdi dir="auto">{c.closingSummary}</bdi>
                  </span>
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
    </aside>
  );
}

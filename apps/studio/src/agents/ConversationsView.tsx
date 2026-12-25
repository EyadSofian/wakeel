import { Link } from "@tanstack/react-router";
import type { ConversationHistoryItem, ConversationStatus } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  EmptyState,
  HeaderSearch,
  MessageBubble,
  SEGMENT_ITEM,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
  useDebounced,
} from "@wakeel/ui";
import { CircleAlert, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { type MessageKey, useLocale, useT } from "../i18n";

import { ProblemBanner } from "../shell/ProblemBanner";
import { SidePanel } from "../shell/SidePanel";
import { type ConversationFilter, useConversations, useTranscript } from "./conversations-api";

/**
 * The Conversations view of Agent → Conversations (ADR-099 §5): live threads, newest activity
 * first, searchable by person or message text, filtered to problems or hand-offs. Opening one
 * shows its transcript; each answer links to its run, whose timeline is the trace.
 */

const FILTERS: { id: ConversationFilter; key: MessageKey }[] = [
  { id: "all", key: "conversations.filter.all" },
  { id: "problems", key: "conversations.filter.problems" },
  { id: "handed_off", key: "conversations.filter.handedOff" },
];

const STATUS_TONE: Partial<Record<ConversationStatus, "success" | "warning" | "error">> = {
  handed_off: "warning",
  waiting_external: "warning",
};

export function ConversationList({
  workspaceId,
  botId,
  open,
  onOpen,
}: {
  workspaceId: string;
  botId: string;
  open: string | undefined;
  onOpen: (conversationId: string) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed);
  const list = useConversations(workspaceId, botId, { filter, search });
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.data) ?? [], [list.data]);
  const when = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
    [locale],
  );
  const narrowed = filter !== "all" || search.trim() !== "";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <HeaderSearch
          label={t("conversations.search")}
          placeholder={t("conversations.searchPlaceholder")}
          value={typed}
          onChange={setTyped}
          icon={<Search />}
        />
        <fieldset className="wk-segments m-0" aria-label={t("conversations.filter")}>
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={SEGMENT_ITEM}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {t(f.key)}
            </button>
          ))}
        </fieldset>
      </div>
      {list.error ? (
        <ProblemBanner error={list.error} />
      ) : !list.isPending && rows.length === 0 ? (
        <div className="wk-dashboard-table">
          <EmptyState
            title={t(narrowed ? "conversations.empty.filteredTitle" : "conversations.empty.title")}
            detail={t(narrowed ? "conversations.empty.filteredDetail" : "conversations.empty.detail")}
          />
        </div>
      ) : (
        <div className="wk-dashboard-table">
          <Table stack label={t("conversations.table")} fixed>
            <THead>
              <tr>
                <Th>{t("conversations.col.person")}</Th>
                <Th>{t("conversations.col.status")}</Th>
                <Th>{t("conversations.col.last")}</Th>
              </tr>
            </THead>
            <tbody>
              {list.isPending
                ? [0, 1, 2].map((i) => (
                    <Tr key={i} aria-hidden="true">
                      {[0, 1, 2].map((j) => (
                        <Td key={j}>
                          <Skeleton className="h-3 w-11" />
                        </Td>
                      ))}
                    </Tr>
                  ))
                : rows.map((c) => (
                    <Tr
                      key={c.id}
                      onClick={() => onOpen(c.id)}
                      className={`cursor-pointer ${open === c.id ? "bg-accent-subtle" : ""}`}
                    >
                      <Td>
                        <button
                          type="button"
                          onClick={() => onOpen(c.id)}
                          className="flex w-full min-w-0 items-center gap-3 text-start"
                        >
                          {c.hasError ? (
                            <CircleAlert
                              className="size-icon shrink-0 text-error"
                              aria-label={t("conversations.problem")}
                            />
                          ) : null}
                          <PersonName conversation={c} />
                        </button>
                      </Td>
                      <Td>
                        <Badge {...(STATUS_TONE[c.status] ? { tone: STATUS_TONE[c.status] } : {})}>
                          {t(`conversations.status.${c.status}`)}
                        </Badge>
                      </Td>
                      <Td>{when.format(new Date(c.lastActivityAt))}</Td>
                    </Tr>
                  ))}
            </tbody>
          </Table>
          {list.hasNextPage ? (
            <div className="flex justify-center p-5">
              <Button onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {list.isFetchingNextPage ? t("conversations.loadingMore") : t("conversations.more")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** The person's name (or id when there is none), with their id and the channel under it. */
function PersonName({ conversation }: { conversation: ConversationHistoryItem }) {
  const { name, externalId } = conversation.user;
  return (
    <span className="flex min-w-0 flex-col">
      <span dir="auto" className="truncate text-body font-medium text-primary">
        {name || externalId}
      </span>
      <span className="truncate text-small text-secondary">
        {name ? <bdi>{externalId}</bdi> : null}
        {name ? " · " : null}
        <bdi dir="auto">{conversation.connectionName}</bdi>
      </span>
    </span>
  );
}

/** One conversation's transcript, oldest at the top, with earlier pages loaded on request. */
export function ConversationPanel({
  workspaceId,
  botId,
  conversationId,
  onClose,
  onOpenRun,
}: {
  workspaceId: string;
  botId: string;
  conversationId: string;
  onClose: () => void;
  onOpenRun: (turnId: string) => void;
}) {
  const t = useT();
  const transcript = useTranscript(workspaceId, botId, conversationId);
  // Pages arrive newest first; each page is already oldest-to-newest inside.
  const messages = useMemo(
    () => (transcript.data?.pages ?? []).toReversed().flatMap((p) => p.messages),
    [transcript.data],
  );
  const conversation = transcript.data?.pages[0]?.conversation;

  return (
    <SidePanel
      pane="conversations-conversation"
      resizeLabel={t("conversations.resize")}
      label={t("conversations.panel")}
      title={
        conversation ? <bdi>{conversation.user.name || conversation.user.externalId}</bdi> : t("conversations.panel")
      }
      closeLabel={t("conversations.close")}
      onClose={onClose}
    >
      {transcript.error ? <ProblemBanner error={transcript.error} /> : null}
      {conversation ? (
        <p className="flex flex-wrap items-center gap-3 text-small text-tertiary">
          {conversation.user.name ? <bdi>{conversation.user.externalId}</bdi> : null}
          <bdi dir="auto">{conversation.connectionName}</bdi>
          <Badge {...(STATUS_TONE[conversation.status] ? { tone: STATUS_TONE[conversation.status] } : {})}>
            {t(`conversations.status.${conversation.status}`)}
          </Badge>
          {conversation.inboxThreadId ? (
            <Link
              to="/w/$workspaceId/inbox"
              params={{ workspaceId }}
              search={{ thread: conversation.inboxThreadId }}
              className="text-accent-text"
            >
              {t("conversations.openInInbox")}
            </Link>
          ) : null}
        </p>
      ) : null}
      {transcript.hasNextPage ? (
        <Button onClick={() => void transcript.fetchNextPage()} disabled={transcript.isFetchingNextPage}>
          {transcript.isFetchingNextPage ? t("conversations.loadingMore") : t("conversations.earlier")}
        </Button>
      ) : null}
      {transcript.isPending ? (
        <div className="flex flex-col gap-3" aria-hidden="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : messages.length === 0 && !transcript.error ? (
        <p className="text-body text-secondary">{t("conversations.noMessages")}</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {messages.map((m, i) => {
            // A run link under the last answer of each turn, so a reader goes from words to steps.
            const next = messages[i + 1];
            const endsTurn = m.direction === "out" && m.turnId !== undefined && next?.turnId !== m.turnId;
            return (
              <li key={m.id} className="flex flex-col gap-2">
                <MessageBubble direction={m.direction} payload={m.payload} citations={m.citations} disabled />
                {endsTurn && m.turnId ? (
                  <button
                    type="button"
                    onClick={() => m.turnId && onOpenRun(m.turnId)}
                    className="self-start rounded-sm px-2 py-1 text-small text-accent-text hover:bg-subtle"
                  >
                    {t("conversations.openRun")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </SidePanel>
  );
}

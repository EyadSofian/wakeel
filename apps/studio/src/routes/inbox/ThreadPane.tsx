import type { Handler, InboxMessage, InternalNote, SendReplyRequest, ThreadDetail } from "@wakeel/contracts/browser";
import { Button, buttonClasses, Dialog, EmptyState, Field, Monogram, Select, Skeleton, Textarea } from "@wakeel/ui";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Clock,
  LayoutTemplate,
  MoreHorizontal,
  Paperclip,
  RotateCw,
  SendHorizontal,
  StickyNote,
} from "lucide-react";
import { type FormEvent, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { drafts, useDraft } from "../../api/drafts";
import {
  useAddNote,
  useClaim,
  useMarkRead,
  useMe,
  usePending,
  useResolve,
  useResumeAi,
  useRetrySend,
  useSendReply,
  useSnooze,
  useThread,
} from "../../api/inbox";
import { useWorkspace } from "../../api/queries";
import { MAX_FILES, uploads, useUploads } from "../../api/uploads";
import { useLocale, useT } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AssignDialog } from "./AssignDialog";
import { AttachedFiles } from "./AttachedFiles";
import { Attachment } from "./Attachment";
import { ChannelMark } from "./ChannelMark";
import { DeliveryIcon } from "./DeliveryIcon";
import { type FilesKey, useFilesT } from "./files-copy";
import { HANDLER_LABEL, KIND_LABEL, retryKind, windowRemaining } from "./model";
import { TemplateDialog } from "./TemplateDialog";
import "../../styles/inbox-files.css";

const CATEGORIES = ["resolved", "won", "booked", "not_interested", "support", "spam", "other"] as const;
const SYSTEM_TEXT: Record<string, Parameters<ReturnType<typeof useT>>[0]> = {
  claimed: "inbox.system.claim",
  assigned: "inbox.system.assigned",
  released: "inbox.system.released",
  resolved: "inbox.system.resolved",
  ai_resumed: "inbox.system.aiResumed",
  agent_not_published: "inbox.system.agentNotPublished",
  workspace_blocked: "inbox.system.workspaceBlocked",
};

type Entry = { at: string; kind: "message"; message: InboxMessage } | { at: string; kind: "note"; note: InternalNote };

/** One open conversation: its timeline, the actions a person may take, and the composer. */
export function ThreadPane({
  workspaceId,
  threadId,
  onBack,
  tools,
}: {
  workspaceId: string;
  threadId: string;
  onBack: () => void;
  /** Controls the screen adds at the end of the header (ADR-119: fold the contact pane). */
  tools?: ReactNode;
}) {
  const t = useT();
  const detail = useThread(workspaceId, threadId);
  const markRead = useMarkRead(workspaceId, threadId);
  const readSeq = useRef(0);

  // Opening a conversation, and every message that arrives while it is open, marks it read.
  useEffect(() => {
    const seq = detail.data?.lastSeq ?? 0;
    if (seq > readSeq.current) {
      readSeq.current = seq;
      markRead.mutate({ seq });
    }
  }, [detail.data?.lastSeq, markRead.mutate]);

  if (detail.isPending) {
    return (
      <div className="flex flex-col gap-5 p-7" role="status" aria-label={t("inbox.thread.loading")}>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-10 w-1/2" />
      </div>
    );
  }
  if (detail.isError) {
    return (
      <div className="p-7">
        <ProblemBanner error={detail.error} />
      </div>
    );
  }
  return <Loaded workspaceId={workspaceId} threadId={threadId} data={detail.data} onBack={onBack} tools={tools} />;
}

function Loaded({
  workspaceId,
  threadId,
  data,
  onBack,
  tools,
}: {
  workspaceId: string;
  threadId: string;
  data: ThreadDetail;
  onBack: () => void;
  tools?: ReactNode;
}) {
  const t = useT();
  const { locale } = useLocale();
  const workspace = useWorkspace(workspaceId);
  const me = useMe(workspaceId);
  const can = (p: string) => workspace.data?.permissions.includes(p) ?? false;
  const thread = data.thread;
  const claim = useClaim(workspaceId, threadId);
  const [resolving, setResolving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // A picture that loads late or a composer that grows must not push the newest line out of sight.
  // Someone reading further up is left where they are.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const follow = () => {
      if (atEnd.current) log.scrollTop = log.scrollHeight;
    };
    // Only moving up leaves the end: the lines may have grown since the scroll this event reports.
    let last = log.scrollTop;
    const moved = () => {
      if (log.scrollHeight - log.clientHeight - log.scrollTop < 48) atEnd.current = true;
      else if (log.scrollTop < last) atEnd.current = false;
      last = log.scrollTop;
    };
    const observer = new ResizeObserver(follow);
    observer.observe(log);
    log.addEventListener("scroll", moved, { passive: true });
    // Media events do not bubble; they are heard on the way down.
    log.addEventListener("load", follow, true);
    log.addEventListener("loadedmetadata", follow, true);
    return () => {
      observer.disconnect();
      log.removeEventListener("scroll", moved);
      log.removeEventListener("load", follow, true);
      log.removeEventListener("loadedmetadata", follow, true);
    };
  }, []);
  // Scrolls the conversation itself to the newest line, never the page around it.
  useEffect(() => {
    const log = logRef.current;
    if (!log || data.lastSeq + data.notes.length === 0) return;
    const toEnd = () => {
      log.scrollTop = log.scrollHeight;
    };
    toEnd();
    // Fonts and long lines settle a frame later; follow them to the end.
    const frame = requestAnimationFrame(toEnd);
    return () => cancelAnimationFrame(frame);
  }, [data.lastSeq, data.notes.length]);
  const mine = thread.ownerMembershipId !== null && thread.ownerMembershipId === me.membershipId;
  const clock = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), [locale]);
  const day = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);

  const entries = useMemo<Entry[]>(
    () =>
      [
        ...data.messages.map((m): Entry => ({ at: m.createdAt, kind: "message", message: m })),
        ...data.notes.map((n): Entry => ({ at: n.createdAt, kind: "note", note: n })),
      ].sort((a, b) => a.at.localeCompare(b.at)),
    [data.messages, data.notes],
  );
  const resolved = thread.status === "resolved";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="wk-thread-head">
        <div className="wk-thread-head__row">
          <Button
            variant="ghost"
            size="compact"
            className="wk-inbox__back"
            onClick={onBack}
            aria-label={t("inbox.thread.back")}
            icon={<ArrowLeft className="rtl:rotate-180" />}
          />
          <Monogram name={thread.displayName} shape="round" />
          <div className="wk-thread-head__who">
            <h2 className="wk-thread-head__name">
              <bdi dir="auto">{thread.displayName}</bdi>
            </h2>
            <p className="wk-thread-head__sub">
              <ChannelMark kind={thread.channelKind} size="sm" />
              <span className="truncate">
                {t(KIND_LABEL[thread.channelKind])} · <bdi dir="auto">{thread.channelName}</bdi>
              </span>
            </p>
          </div>
          <span
            className="wk-handler"
            data-handler={thread.handler === "ai" ? "ai" : thread.handler === "member" ? "person" : "waiting"}
          >
            {t(HANDLER_LABEL[thread.handler])}
          </span>
          {can("inbox.reply") && !resolved ? (
            <>
              {!mine ? (
                <Button size="compact" variant="primary" disabled={claim.isPending} onClick={() => claim.mutate()}>
                  {t("inbox.action.claim")}
                </Button>
              ) : null}
              <Button size="compact" icon={<Check />} onClick={() => setResolving(true)}>
                {t("inbox.action.resolve")}
              </Button>
              <MoreMenu
                workspaceId={workspaceId}
                threadId={threadId}
                handler={thread.handler}
                {...(can("inbox.assign") ? { onAssign: () => setAssigning(true) } : {})}
              />
            </>
          ) : null}
          {tools}
        </div>
        {claim.isError ? <ProblemBanner error={claim.error} /> : null}
      </header>

      <div ref={logRef} className="wk-thread-log" role="log" aria-label={t("inbox.thread.messages")}>
        {entries.length === 0 ? (
          <EmptyState title={t("inbox.pick.title")} />
        ) : (
          entries.map((e, i) => {
            const stamp = new Date(e.at);
            const previous = entries[i - 1];
            const newDay = !previous || new Date(previous.at).toDateString() !== stamp.toDateString();
            return (
              <Fragment key={e.kind === "note" ? e.note.id : e.message.id}>
                {newDay ? <p className="wk-msg-day">{day.format(stamp)}</p> : null}
                {e.kind === "note" ? (
                  <Note note={e.note} time={clock.format(stamp)} />
                ) : (
                  <Bubble
                    workspaceId={workspaceId}
                    threadId={threadId}
                    message={e.message}
                    time={clock.format(stamp)}
                    canRetry={can("inbox.reply")}
                  />
                )}
              </Fragment>
            );
          })
        )}
      </div>

      {can("inbox.reply") ? <Composer workspaceId={workspaceId} threadId={threadId} data={data} /> : null}
      <ResolveDialog
        workspaceId={workspaceId}
        threadId={threadId}
        open={resolving}
        onClose={() => setResolving(false)}
      />
      {assigning ? (
        <AssignDialog
          workspaceId={workspaceId}
          threadId={threadId}
          owner={thread.ownerMembershipId}
          onClose={() => setAssigning(false)}
        />
      ) : null}
    </div>
  );
}

function Bubble({
  workspaceId,
  threadId,
  message: m,
  time,
  canRetry,
}: {
  workspaceId: string;
  threadId: string;
  message: InboxMessage;
  time: string;
  canRetry: boolean;
}) {
  const t = useT();
  const f = useFilesT();
  const retry = useRetrySend(workspaceId, threadId);
  if (m.authorType === "system") {
    const key = m.body ? SYSTEM_TEXT[m.body] : undefined;
    return (
      <p className="wk-msg-event">
        <span>
          <bdi dir="auto">{key ? t(key) : (m.body ?? "")}</bdi> · {time}
        </span>
      </p>
    );
  }
  const mine = m.direction === "outbound";
  const kind = retryKind(m.delivery?.state);
  const failed = kind !== null && kind !== undefined;
  const author =
    m.authorType === "agent"
      ? t("inbox.author.agent")
      : m.authorType === "member"
        ? t("inbox.author.member")
        : m.authorType === "business_app"
          ? t("inbox.author.businessApp")
          : t("inbox.author.customer");
  return (
    <div
      className="wk-msg"
      data-side={mine ? "out" : "in"}
      data-author={m.authorType}
      data-failed={failed || undefined}
    >
      <div className="wk-msg__bubble">
        {m.attachments.map((a) => (
          <Attachment key={a.id} workspaceId={workspaceId} kind={m.kind} file={a} />
        ))}
        {m.body !== null || m.attachments.length === 0 ? (
          <p className="wk-msg__text" dir="auto">
            {m.body ?? (FILE_WORDS[m.kind] ? f(FILE_WORDS[m.kind] as FilesKey) : `[${m.kind}]`)}
          </p>
        ) : null}
      </div>
      <div className="wk-msg__meta">
        <span>{author}</span>
        <span aria-hidden="true">·</span>
        <span>{time}</span>
        {m.delivery && !failed ? <DeliveryIcon state={m.delivery.state} /> : null}
      </div>
      {m.delivery?.state === "cancelled" && m.delivery.errorCode ? (
        <p className="wk-msg__meta">{cancelText(t, m.delivery.errorCode)}</p>
      ) : null}
      {failed && m.delivery ? (
        <div className="wk-msg__failure" role="status">
          <CircleAlert aria-hidden="true" />
          <span className="wk-msg__failure-text">
            <strong>{t(kind === "confirm" ? "inbox.delivery.unknown" : "inbox.delivery.failed")}</strong>
            {m.delivery.errorDetail ? (
              <bdi dir="auto" title={m.delivery.errorDetail}>
                {m.delivery.errorDetail}
              </bdi>
            ) : kind === "confirm" ? (
              <span>{t("inbox.retry.unknownHelp")}</span>
            ) : null}
          </span>
          {canRetry ? (
            <button
              type="button"
              className="wk-msg__retry"
              disabled={retry.isPending}
              onClick={() => retry.mutate({ outboundId: m.delivery?.id ?? "", confirmUnknown: kind === "confirm" })}
            >
              <RotateCw aria-hidden="true" />
              {kind === "confirm" ? t("inbox.retry.confirm") : t("inbox.retry")}
            </button>
          ) : null}
        </div>
      ) : null}
      {retry.isError ? <ProblemBanner error={retry.error} /> : null}
    </div>
  );
}

/** A file whose bytes are elsewhere, such as a picture the agent sent by its address. */
const FILE_WORDS: Partial<Record<InboxMessage["kind"], FilesKey>> = {
  image: "files.image",
  audio: "files.audio",
  video: "files.video",
  file: "files.file",
};

function cancelText(t: ReturnType<typeof useT>, code: string): string {
  const key = `inbox.cancel.${code}` as const;
  const known = ["taken_over", "stale_reply", "opted_out", "window_closed", "channel_not_active", "handler_changed"];
  return known.includes(code) ? t(key as Parameters<typeof t>[0]) : t("inbox.delivery.cancelled");
}

function Note({ note, time }: { note: InternalNote; time: string }) {
  const t = useT();
  return (
    <div className="wk-msg" data-side="out" data-author="note">
      <div className="wk-msg__bubble">
        <p className="wk-msg__label">
          <StickyNote aria-hidden="true" />
          {t("inbox.note.label")}
        </p>
        <p className="wk-msg__text" dir="auto">
          {note.body}
        </p>
      </div>
      <div className="wk-msg__meta">
        <span>{time}</span>
      </div>
    </div>
  );
}

function Composer({ workspaceId, threadId, data }: { workspaceId: string; threadId: string; data: ThreadDetail }) {
  const t = useT();
  const f = useFilesT();
  const send = useSendReply(workspaceId, threadId);
  const addNote = useAddNote(workspaceId, threadId);
  const [tab, setTab] = useState<"reply" | "note">("reply");
  // Kept outside this component, which is remounted for every conversation, and apart per tab.
  const text = useDraft(threadId, tab);
  const window = data.thread.windowState;
  const left = windowRemaining(data.thread.windowClosesAt, new Date());
  const blocked = tab === "reply" && window === "closed";
  const newActivity =
    tab === "reply" && send.isError && (send.error as { code?: string }).code === "new_activity_since_open";
  const attached = useUploads(threadId);
  const picker = useRef<HTMLInputElement>(null);
  const [full, setFull] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const files = tab === "reply" ? attached : [];
  const waiting = files.some((u) => u.state !== "ready");
  const whatsapp = data.thread.channelKind === "whatsapp";
  const attach = (list: FileList | null) => {
    if (list && list.length > 0) setFull(!uploads.add(workspaceId, threadId, [...list]));
  };

  const submit = (e: FormEvent, confirmed = false) => {
    e.preventDefault();
    const body = text.trim();
    if ((!body && files.length === 0) || blocked || waiting) return;
    // `mutateAsync`, because it still answers after a switch to another conversation: a message that
    // was accepted must not wait there as a draft. The error itself is shown from the mutation.
    if (tab === "note") {
      addNote.mutateAsync({ body, mentions: [] }).then(
        () => drafts.accepted(threadId, "note", body),
        () => undefined,
      );
      return;
    }
    const attachmentIds = files.flatMap((u) => u.attachmentId ?? []);
    const sending = files.map((u) => u.key);
    send
      .mutateAsync({
        clientKey: drafts.keyFor(threadId, body, attachmentIds),
        body,
        attachmentIds: attachmentIds as SendReplyRequest["attachmentIds"],
        seenSeq: data.lastSeq,
        confirmedNewActivity: confirmed,
      })
      .then(
        () => {
          drafts.accepted(threadId, "reply", body, attachmentIds);
          uploads.remove(threadId, sending);
          setFull(false);
        },
        () => undefined,
      );
  };

  return (
    <>
      <form className="wk-composer" data-mode={tab} onSubmit={submit}>
        {newActivity ? (
          <div className="wk-composer__notice">
            <p>{t("inbox.newActivity")}</p>
            <Button size="compact" onClick={(e) => submit(e as unknown as FormEvent, true)}>
              {t("inbox.composer.sendAnyway")}
            </Button>
          </div>
        ) : tab === "reply" && send.isError ? (
          <ProblemBanner error={send.error} />
        ) : null}
        {blocked ? (
          <div className="wk-composer__notice" role="status">
            <p>{f(whatsapp ? "templates.windowClosed" : "files.windowClosed")}</p>
            {whatsapp ? (
              <Button variant="primary" size="compact" onClick={() => setChoosing(true)}>
                {f("templates.send")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {tab === "note" && addNote.isError ? <ProblemBanner error={addNote.error} /> : null}
        <div className="wk-composer__box">
          <div className="wk-composer__tabs" role="tablist">
            {(["reply", "note"] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className="wk-composer__tab"
                onClick={() => setTab(id)}
              >
                {t(id === "reply" ? "inbox.composer.reply" : "inbox.composer.note")}
              </button>
            ))}
          </div>
          <AttachedFiles workspaceId={workspaceId} threadId={threadId} files={files} />
          {full && tab === "reply" ? (
            <p className="wk-composer__hint px-6 pt-4" data-tone="warning" role="status">
              {f("files.error.count", { max: MAX_FILES })}
            </p>
          ) : null}
          <textarea
            aria-label={t(tab === "reply" ? "inbox.composer.reply" : "inbox.composer.note")}
            // Empty, `auto` means left to right, which puts the Arabic placeholder on the wrong side.
            dir={text ? "auto" : undefined}
            rows={2}
            className="wk-composer__input"
            placeholder={t(tab === "reply" ? "inbox.composer.replyPlaceholder" : "inbox.composer.notePlaceholder")}
            value={text}
            disabled={blocked}
            onChange={(e) => drafts.set(threadId, tab, e.target.value)}
            onPaste={(e) => {
              // A picture copied from elsewhere; text is pasted as text.
              if (tab !== "reply" || e.clipboardData.files.length === 0) return;
              e.preventDefault();
              attach(e.clipboardData.files);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e as unknown as FormEvent);
            }}
          />
          <div className="wk-composer__bar">
            {tab === "reply" ? (
              <div className="wk-composer__tools">
                <input
                  ref={picker}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    attach(e.target.files);
                    e.target.value = "";
                  }}
                />
                <Button
                  variant="ghost"
                  size="compact"
                  aria-label={f("files.attach")}
                  title={f("files.attach")}
                  disabled={blocked}
                  icon={<Paperclip />}
                  onClick={() => picker.current?.click()}
                />
                {whatsapp && !blocked ? (
                  <Button
                    variant="ghost"
                    size="compact"
                    aria-label={f("templates.send")}
                    title={f("templates.send")}
                    icon={<LayoutTemplate />}
                    onClick={() => setChoosing(true)}
                  />
                ) : null}
              </div>
            ) : null}
            <p className="wk-composer__hint">
              {blocked ? null : tab === "reply" && data.thread.status === "resolved" ? (
                t("inbox.composer.reopens")
              ) : tab === "reply" && data.thread.handler === "ai" && !data.thread.aiPaused ? (
                t("inbox.composer.agentActive")
              ) : tab === "reply" && window === "tag" ? (
                t("inbox.composer.tag")
              ) : tab === "reply" && window === "open" && left && left.hours < 3 ? (
                <>
                  <Clock aria-hidden="true" />
                  {t("inbox.composer.windowLeft", { hours: left.hours, minutes: left.minutes })}
                </>
              ) : null}
            </p>
            <Button
              type="submit"
              variant="primary"
              size="compact"
              icon={<SendHorizontal className="size-icon wk-flip-rtl" aria-hidden="true" />}
              disabled={
                blocked || waiting || (text.trim() === "" && files.length === 0) || send.isPending || addNote.isPending
              }
            >
              {t(tab === "reply" ? "inbox.composer.send" : "inbox.composer.addNote")}
            </Button>
          </div>
        </div>
      </form>
      {/* Outside the form: submitting the template must not also submit the reply. */}
      {choosing ? (
        <TemplateDialog
          workspaceId={workspaceId}
          threadId={threadId}
          channelId={data.thread.channelId}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}

/** Everything that is not the main action: wait for the customer, snooze, hand back to the agent. */
function MoreMenu({
  workspaceId,
  threadId,
  handler,
  onAssign,
}: {
  workspaceId: string;
  threadId: string;
  handler: Handler;
  /** Only for members who may assign. */
  onAssign?: () => void;
}) {
  const t = useT();
  const f = useFilesT();
  const snooze = useSnooze(workspaceId, threadId);
  const pending = usePending(workspaceId, threadId);
  const resumeAi = useResumeAi(workspaceId, threadId);
  const at = (hours: number) => ({ until: new Date(Date.now() + hours * 3_600_000).toISOString(), untilReply: false });
  const tomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return { until: d.toISOString(), untilReply: false };
  };
  return (
    <>
      <Menu
        label={t("inbox.action.more")}
        align="end"
        triggerClassName={buttonClasses("ghost", "compact")}
        trigger={<MoreHorizontal className="size-icon" aria-hidden="true" />}
      >
        {(close) => (
          <>
            {onAssign ? (
              <MenuItem
                onSelect={() => {
                  close();
                  onAssign();
                }}
              >
                {f("assign.action")}
              </MenuItem>
            ) : null}
            {handler !== "ai" ? (
              <MenuItem
                onSelect={() => {
                  close();
                  resumeAi.mutate();
                }}
              >
                {t("inbox.action.resumeAi")}
              </MenuItem>
            ) : null}
            <MenuItem
              onSelect={() => {
                close();
                pending.mutate();
              }}
            >
              {t("inbox.action.pending")}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                snooze.mutate(at(1));
              }}
            >
              {t("inbox.snooze.oneHour")}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                snooze.mutate(at(4));
              }}
            >
              {t("inbox.snooze.fourHours")}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                snooze.mutate(tomorrow());
              }}
            >
              {t("inbox.snooze.tomorrow")}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                close();
                snooze.mutate({ untilReply: true });
              }}
            >
              {t("inbox.snooze.untilReply")}
            </MenuItem>
          </>
        )}
      </Menu>
      {snooze.isError ? <ProblemBanner error={snooze.error} /> : null}
      {pending.isError ? <ProblemBanner error={pending.error} /> : null}
      {resumeAi.isError ? <ProblemBanner error={resumeAi.error} /> : null}
    </>
  );
}

function ResolveDialog({
  workspaceId,
  threadId,
  open,
  onClose,
}: {
  workspaceId: string;
  threadId: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const resolve = useResolve(workspaceId, threadId);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("resolved");
  const [summary, setSummary] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    resolve.mutate({ category, ...(summary.trim() ? { summary: summary.trim() } : {}) }, { onSuccess: onClose });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("inbox.resolve.title")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("inbox.resolve.cancel")}
          </Button>
          <Button type="submit" form="resolve-form" variant="primary" size="large" disabled={resolve.isPending}>
            {t("inbox.resolve.confirm")}
          </Button>
        </>
      }
    >
      <form id="resolve-form" className="flex flex-col gap-7" onSubmit={submit} noValidate>
        {resolve.isError ? <ProblemBanner error={resolve.error} /> : null}
        <Field label={t("inbox.resolve.category")}>
          {(p) => (
            <Select {...p} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`inbox.category.${c}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("inbox.resolve.summary")} help={t("inbox.resolve.summaryHelp")}>
          {(p) => <Textarea {...p} dir="auto" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}

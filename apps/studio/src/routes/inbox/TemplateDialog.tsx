import type { ChannelTemplate } from "@wakeel/contracts/browser";
import { Button, Dialog, EmptyState, Field, Input, Skeleton } from "@wakeel/ui";
import { ArrowLeft } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { clientKey } from "../../api/drafts";
import { useSendTemplate, useTemplates } from "../../api/inbox-files";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useFilesT } from "./files-copy";
import { matches, previewTemplate, sendable } from "./template-text";

/** Choose an approved template, fill its values, read what the customer will read, send. */
export function TemplateDialog({
  workspaceId,
  threadId,
  channelId,
  onClose,
}: {
  workspaceId: string;
  threadId: string;
  channelId: string;
  onClose: () => void;
}) {
  const f = useFilesT();
  const list = useTemplates(workspaceId, channelId);
  const send = useSendTemplate(workspaceId, threadId);
  const [chosen, setChosen] = useState<ChannelTemplate | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  // One key per filling-in: sending again after a dropped connection is not a second message.
  const key = useRef(clientKey());
  const filled = chosen?.variables.every((v) => (values[v.key] ?? "").trim() !== "") ?? false;
  const choose = (template: ChannelTemplate | null) => {
    send.reset();
    setValues({});
    key.current = clientKey();
    setChosen(template);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (chosen && filled)
      send.mutate({ clientKey: key.current, templateId: chosen.id, values }, { onSuccess: onClose });
  };
  return (
    <Dialog
      open
      scrollBody
      onOpenChange={(open) => !open && onClose()}
      title={f("templates.title")}
      description={f("templates.about")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {f("templates.cancel")}
          </Button>
          {chosen ? (
            <Button
              type="submit"
              form="template-form"
              variant="primary"
              size="large"
              disabled={!filled || send.isPending}
            >
              {f("templates.confirm")}
            </Button>
          ) : null}
        </>
      }
    >
      {chosen ? (
        <form id="template-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
          <Button
            variant="ghost"
            size="compact"
            className="self-start"
            icon={<ArrowLeft className="rtl:rotate-180" />}
            onClick={() => choose(null)}
          >
            {f("templates.back")}
          </Button>
          {send.isError ? <ProblemBanner error={send.error} /> : null}
          {chosen.variables.map((v) => (
            <Field
              key={v.key}
              label={f("templates.value", { key: v.key })}
              {...(v.example ? { help: f("templates.example", { example: v.example }) } : {})}
            >
              {(p) => (
                <Input
                  {...p}
                  dir="auto"
                  maxLength={1024}
                  value={values[v.key] ?? ""}
                  onChange={(e) => {
                    key.current = clientKey();
                    setValues((x) => ({ ...x, [v.key]: e.target.value }));
                  }}
                />
              )}
            </Field>
          ))}
          <section className="wk-template__preview" aria-label={f("templates.preview")}>
            <h3>{f("templates.preview")}</h3>
            <p dir="auto" className="wk-msg__text">
              {previewTemplate(chosen, values)}
            </p>
            {chosen.buttons.length > 0 ? (
              <ul dir="auto">
                {chosen.buttons.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : null}
          </section>
        </form>
      ) : list.isPending ? (
        <div className="flex flex-col gap-4" role="status" aria-label={f("templates.loading")}>
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : list.isError ? (
        <>
          <ProblemBanner error={list.error} />
          <Button className="self-start" onClick={() => void list.refetch()}>
            {f("templates.reload")}
          </Button>
        </>
      ) : list.data.length === 0 ? (
        <EmptyState title={f("templates.empty.title")} detail={f("templates.empty.detail")} />
      ) : (
        <TemplateList templates={list.data} onChoose={choose} />
      )}
    </Dialog>
  );
}

const STATUSES = ["pending", "rejected", "paused", "disabled"] as const;
const isKnownStatus = (s: string): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s);

/** Templates by name and text. Without `onChoose` it only shows them, as the Channels page does. */
export function TemplateList({
  templates,
  onChoose,
}: {
  templates: readonly ChannelTemplate[];
  onChoose?: (template: ChannelTemplate) => void;
}) {
  const f = useFilesT();
  const [search, setSearch] = useState("");
  const found = templates.filter((t) => matches(t, search));
  const ready = found.filter(sendable);
  const rest = found.filter((t) => !sendable(t));
  const line = (t: ChannelTemplate) => (
    <>
      <span className="wk-template__name">
        <bdi dir="ltr">{t.name}</bdi>
        <span>
          {f(`templates.category.${t.category}`)} · <bdi dir="ltr">{t.language}</bdi>
        </span>
      </span>
      <span className="wk-template__body" dir="auto">
        {t.body}
      </span>
      {sendable(t) ? null : (
        <span className="wk-template__why">
          {t.unsupported
            ? f(`templates.why.${t.unsupported}`)
            : isKnownStatus(t.status)
              ? f(`templates.status.${t.status}`)
              : f("templates.why.status", { status: t.status })}
        </span>
      )}
    </>
  );
  return (
    <div className="flex flex-col gap-4">
      {templates.length > 5 ? (
        <Input
          type="search"
          dir="auto"
          aria-label={f("templates.search")}
          placeholder={f("templates.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      ) : null}
      {found.length === 0 ? <p className="text-small text-secondary">{f("templates.noMatch")}</p> : null}
      {ready.length > 0 ? (
        <ul className="wk-template__list">
          {ready.map((t) => (
            <li key={t.id}>
              {onChoose ? (
                <button type="button" className="wk-template" onClick={() => onChoose(t)}>
                  {line(t)}
                </button>
              ) : (
                <div className="wk-template">{line(t)}</div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {rest.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-small text-secondary">{f("templates.notSendable")}</h3>
          <ul className="wk-template__list">
            {rest.map((t) => (
              <li key={t.id} className="wk-template" data-off>
                {line(t)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

// The Test tab: send a test webhook, and send a message as a customer and read the replies.
import type { StudioConnection, TurnResult } from "@wakeel/contracts/browser";
import { Banner, Button, Field, Input } from "@wakeel/ui";
import { useState } from "react";
import { useTestMessage, useTestWebhook } from "../../../api/connections";
import { useLocale, useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { describeError } from "../model";
import { type Ids, Section } from "./shared";

export function TestTab({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const { t, formatNumber, locale } = useLocale();
  const test = useTestWebhook(ids.workspaceId, ids.botId, ids.connectionId);
  const message = useTestMessage(ids.workspaceId, ids.botId, ids.connectionId);
  const [text, setText] = useState("");
  const result = test.data;
  const problem = describeError(result?.error, t, locale);
  return (
    <div className="flex flex-col gap-10">
      <Section
        title={t("connections.test.title")}
        description={t("connections.test.description")}
        actions={
          <Button disabled={test.isPending || !c.webhookUrl} onClick={() => test.mutate()}>
            {t("connections.test.send")}
          </Button>
        }
      >
        {!c.webhookUrl ? <p className="text-body text-secondary">{t("connections.test.needsWebhook")}</p> : null}
        {test.isError ? <ProblemBanner error={test.error} /> : null}
        {result ? (
          result.delivered ? (
            <Banner tone="success" title={t("connections.test.accepted.title")}>
              {t("connections.test.accepted.body", {
                status: result.statusCode ?? "",
                ms: formatNumber(result.durationMs, { useGrouping: false }),
              })}
            </Banner>
          ) : (
            <Banner tone="error" title={problem?.title ?? t("connections.test.failed.title")}>
              {result.statusCode ? `${t("connections.test.answered", { status: result.statusCode })} ` : ""}
              {problem?.fix}
            </Banner>
          )
        ) : null}
      </Section>
      <Section title={t("connections.message.title")} description={t("connections.message.description")}>
        <form
          className="flex max-w-inspector-max items-end gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) message.mutate(text.trim());
          }}
        >
          <div className="flex-1">
            <Field label={t("connections.message.field")}>
              {(p) => <Input {...p} dir="auto" value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
          </div>
          <Button type="submit" disabled={message.isPending || !text.trim()}>
            {t("connections.message.send")}
          </Button>
        </form>
        {message.isError ? <ProblemBanner error={message.error} /> : null}
        {message.data ? <Replies result={message.data} /> : null}
      </Section>
    </div>
  );
}

function Replies({ result }: { result: TurnResult }) {
  const t = useT();
  if (result.messages.length === 0)
    return (
      <p className="text-body text-secondary">
        {result.status === "handed_off" ? t("connections.message.noReplyHandedOff") : t("connections.message.noReply")}
      </p>
    );
  return (
    <ul className="flex flex-col gap-3" aria-label={t("connections.message.replies")}>
      {result.messages.map((m) => (
        <li
          key={m.id}
          className="max-w-inspector-max rounded-md bg-subtle px-5 py-3 text-content text-primary"
          dir="auto"
        >
          {m.payload.type === "text" ? m.payload.text : `[${m.payload.type}]`}
        </li>
      ))}
    </ul>
  );
}
